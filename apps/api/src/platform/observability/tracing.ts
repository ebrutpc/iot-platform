import {
  context,
  propagation,
  ROOT_CONTEXT,
  SpanStatusCode,
  trace,
  type Attributes,
  type Context,
  type SpanKind,
} from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  BatchSpanProcessor,
  ParentBasedSampler,
  SamplingDecision,
  SimpleSpanProcessor,
  TracerProvider,
  type Sampler,
  type SpanProcessor,
  type SpanExporter,
} from '@opentelemetry/sdk-trace';
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions';
import { PrismaInstrumentation } from '@prisma/instrumentation';

/*
 * Distributed tracing with OpenTelemetry, instrumented by hand where messages
 * cross a boundary (MQTT → ingestion → Pulsar → consumers) plus Prisma's own
 * instrumentation for queries. No auto-instrumentation: it patches modules at
 * load time, which is unreliable for ESM; the spans that matter are ours.
 */

const TRACER = 'iot-platform';

export interface TracingOptions {
  serviceName: string;
  /** OTLP/HTTP endpoint of a collector, e.g. http://localhost:4318. */
  otlpEndpoint?: string | null;
  /** Tests: spans are exported as soon as they end. */
  exporter?: SpanExporter;
}

export interface Tracing {
  shutdown(): Promise<void>;
}

/**
 * Registers context propagation (always: incoming trace context is passed on
 * even when this process exports nothing) and, if there is somewhere to send
 * spans, a tracer provider.
 */
export function setupTracing(options: TracingOptions): Tracing {
  const contextManager = new AsyncLocalStorageContextManager().enable();
  context.setGlobalContextManager(contextManager);
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());

  const processors: SpanProcessor[] = [];
  if (options.exporter) processors.push(new SimpleSpanProcessor({ exporter: options.exporter }));
  if (options.otlpEndpoint) {
    const url = `${options.otlpEndpoint.replace(/\/$/, '')}/v1/traces`;
    processors.push(new BatchSpanProcessor({ exporter: new OTLPTraceExporter({ url }) }));
  }

  let provider: TracerProvider | null = null;
  let unregister = () => {};
  if (processors.length) {
    provider = new TracerProvider({
      resource: resourceFromAttributes({ [ATTR_SERVICE_NAME]: options.serviceName }),
      spanProcessors: processors,
      sampler: new ParentBasedSampler({ root: dropOrphanQueries }),
    });
    trace.setGlobalTracerProvider(provider);
    unregister = registerInstrumentations({
      tracerProvider: provider,
      instrumentations: [new PrismaInstrumentation()],
    });
  }

  return {
    async shutdown() {
      unregister();
      await provider?.shutdown();
      trace.disable();
      propagation.disable();
      context.disable();
    },
  };
}

/**
 * Root sampler: periodic jobs (offline sweep, outbox relay) query the database
 * every few seconds outside any trace; those lone query spans would bury the
 * traces that matter. Queries inside a trace are kept (decided by the parent).
 */
const dropOrphanQueries: Sampler = {
  shouldSample: (_context, _traceId, spanName) => ({
    decision: spanName.startsWith('prisma:')
      ? SamplingDecision.NOT_RECORD
      : SamplingDecision.RECORD_AND_SAMPLED,
  }),
  toString: () => 'DropOrphanQueries',
};

export interface SpanOptions {
  kind?: SpanKind;
  /** Context to continue (e.g. extracted from a message); default: the active one. */
  parent?: Context;
  attributes?: Attributes;
}

/** Runs `work` in a new active span; a failure is recorded on the span and rethrown. */
export function withSpan<T>(
  name: string,
  options: SpanOptions,
  work: () => Promise<T>,
): Promise<T> {
  const tracer = trace.getTracer(TRACER);
  return tracer.startActiveSpan(
    name,
    { kind: options.kind, attributes: options.attributes },
    options.parent ?? context.active(),
    async (span) => {
      try {
        return await work();
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error));
        span.recordException(err);
        span.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
        throw error;
      } finally {
        span.end();
      }
    },
  );
}

/** The active trace context as message headers (`traceparent`, `tracestate`). */
export function injectTraceContext(): Record<string, string> {
  const carrier: Record<string, string> = {};
  propagation.inject(context.active(), carrier);
  return carrier;
}

/** The trace context carried by message headers; a fresh root when there is none. */
export function extractTraceContext(carrier: Readonly<Record<string, unknown>>): Context {
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(carrier)) {
    if (typeof value === 'string') headers[name.toLowerCase()] = value;
  }
  return propagation.extract(ROOT_CONTEXT, headers);
}

/** Trace and span id of the active span, for log lines. */
export function activeTraceIds(): { trace_id: string; span_id: string } | Record<string, never> {
  const span = trace.getSpan(context.active());
  if (!span) return {};
  const { traceId, spanId } = span.spanContext();
  return { trace_id: traceId, span_id: spanId };
}
