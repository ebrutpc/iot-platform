import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import { Writable } from 'node:stream';
import { JsonLogger } from './json-logger.js';
import { setupTracing, withSpan } from './tracing.js';

function capture() {
  const lines: Record<string, unknown>[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(JSON.parse(chunk.toString()) as Record<string, unknown>);
      done();
    },
  });
  return {
    lines,
    logger: new JsonLogger({ level: 'trace', service: 'iot-api', destination: stream }),
  };
}

describe('JsonLogger (structured JSON logging)', () => {
  it('writes one JSON object per line with time, level, service, context and message', () => {
    const { lines, logger } = capture();

    logger.log('API listening', 'Bootstrap');

    expect(lines).toEqual([
      expect.objectContaining({
        level: 'info',
        service: 'iot-api',
        context: 'Bootstrap',
        msg: 'API listening',
        time: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      }),
    ]);
  });

  it('maps Nest levels and keeps the stack of errors', () => {
    const { lines, logger } = capture();

    logger.warn('slow', 'Ingestion');
    logger.error('failed', 'Error: failed\n    at handler (file.ts:1:1)', 'Consumer');
    logger.debug('details');
    logger.verbose('more details');

    expect(lines.map((l) => l.level)).toEqual(['warn', 'error', 'debug', 'trace']);
    expect(lines[1]).toMatchObject({
      context: 'Consumer',
      stack: expect.stringContaining('at handler'),
    });
  });

  it('logs objects as fields', () => {
    const { lines, logger } = capture();

    logger.log({ event: 'viewed_logs', user_id: 'u-1' }, 'Audit');

    expect(lines[0]).toMatchObject({ event: 'viewed_logs', user_id: 'u-1', context: 'Audit' });
  });

  it('never writes secrets', () => {
    const { lines, logger } = capture();

    logger.log({ password: 'hunter2', headers: { authorization: 'Bearer abc' } });

    expect(JSON.stringify(lines[0])).not.toMatch(/hunter2|Bearer abc/);
  });

  it('adds the trace and span id of the active span, so logs and traces can be joined', async () => {
    const tracing = setupTracing({ serviceName: 'test', exporter: new InMemorySpanExporter() });
    const { lines, logger } = capture();

    await withSpan('work', {}, () => Promise.resolve(logger.log('inside')));
    logger.log('outside');
    await tracing.shutdown();

    expect(lines[0]).toMatchObject({ trace_id: expect.stringMatching(/^[0-9a-f]{32}$/) });
    expect(lines[1]).not.toHaveProperty('trace_id');
  });
});
