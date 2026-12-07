import { context, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import {
  extractTraceContext,
  injectTraceContext,
  setupTracing,
  withSpan,
  type Tracing,
} from './tracing.js';

describe('tracing', () => {
  const exporter = new InMemorySpanExporter();
  let tracing: Tracing;

  beforeAll(() => {
    tracing = setupTracing({ serviceName: 'test', exporter });
  });

  afterAll(async () => {
    await tracing.shutdown();
  });

  beforeEach(() => exporter.reset());

  it('runs work in a span and records it when done', async () => {
    const result = await withSpan('work', { kind: SpanKind.INTERNAL, attributes: { n: 1 } }, () =>
      Promise.resolve(42),
    );

    expect(result).toBe(42);
    expect(exporter.getFinishedSpans()).toMatchObject([{ name: 'work', attributes: { n: 1 } }]);
  });

  it('marks the span as failed and rethrows when the work fails', async () => {
    await expect(withSpan('broken', {}, () => Promise.reject(new Error('boom')))).rejects.toThrow(
      'boom',
    );

    const [span] = exporter.getFinishedSpans();
    expect(span!.status).toEqual({ code: SpanStatusCode.ERROR, message: 'boom' });
    expect(span!.events.map((e) => e.name)).toContain('exception');
  });

  it('nests spans started inside another span', async () => {
    await withSpan('outer', {}, () => withSpan('inner', {}, () => Promise.resolve()));

    const [inner, outer] = exporter.getFinishedSpans();
    expect(inner!.parentSpanContext?.spanId).toBe(outer!.spanContext().spanId);
  });

  it('carries the trace across a message boundary (W3C traceparent)', async () => {
    let carrier: Record<string, string> = {};
    await withSpan('send', { kind: SpanKind.PRODUCER }, () => {
      carrier = injectTraceContext();
      return Promise.resolve();
    });

    await withSpan(
      'receive',
      { kind: SpanKind.CONSUMER, parent: extractTraceContext(carrier) },
      () => Promise.resolve(),
    );

    const [send, receive] = exporter.getFinishedSpans();
    expect(carrier.traceparent).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
    expect(receive!.spanContext().traceId).toBe(send!.spanContext().traceId);
    expect(receive!.parentSpanContext?.spanId).toBe(send!.spanContext().spanId);
  });

  it('drops database spans that belong to no trace (periodic jobs) but keeps nested ones', async () => {
    const tracer = trace.getTracer('test');
    tracer.startSpan('prisma:client:operation').end();
    await withSpan('ingest telemetry', {}, () => {
      tracer.startSpan('prisma:client:operation').end();
      return Promise.resolve();
    });

    expect(exporter.getFinishedSpans().map((span) => span.name)).toEqual([
      'prisma:client:operation',
      'ingest telemetry',
    ]);
  });

  it('starts a new trace when the carrier has no context', async () => {
    await withSpan('orphan', { parent: extractTraceContext({}) }, () => Promise.resolve());

    expect(exporter.getFinishedSpans()[0]!.parentSpanContext).toBeUndefined();
    expect(trace.getSpan(context.active())).toBeUndefined();
  });
});
