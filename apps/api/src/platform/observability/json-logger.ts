import type { LoggerService, LogLevel as NestLogLevel } from '@nestjs/common';
import { pino, type DestinationStream, type Level, type Logger } from 'pino';
import { activeTraceIds } from './tracing.js';

export interface JsonLoggerOptions {
  level: Level;
  service: string;
  /** Default: stdout. */
  destination?: DestinationStream;
}

/** Nest's level names → pino's. */
const LEVELS: Record<NestLogLevel, Level> = {
  fatal: 'fatal',
  error: 'error',
  warn: 'warn',
  log: 'info',
  debug: 'debug',
  verbose: 'trace',
};

const looksLikeStack = (value: unknown) => typeof value === 'string' && /\n\s+at /.test(value);

/**
 * Nest logger writing structured JSON lines (pino): time, level, service,
 * context (the Nest logger name), message, and the active trace and span id,
 * so a log line leads to its trace in Grafana. Credentials are redacted.
 */
export class JsonLogger implements LoggerService {
  private readonly pino: Logger;

  constructor(options: JsonLoggerOptions) {
    this.pino = pino(
      {
        level: options.level,
        base: { service: options.service },
        messageKey: 'msg',
        timestamp: pino.stdTimeFunctions.isoTime,
        formatters: { level: (label) => ({ level: label }) },
        mixin: () => activeTraceIds(),
        redact: {
          paths: ['password', '*.password', 'authorization', '*.authorization', 'token', '*.token'],
          censor: '[redacted]',
        },
      },
      options.destination,
    );
  }

  log(message: unknown, ...params: unknown[]) {
    this.write('log', message, params);
  }
  error(message: unknown, ...params: unknown[]) {
    this.write('error', message, params);
  }
  warn(message: unknown, ...params: unknown[]) {
    this.write('warn', message, params);
  }
  debug(message: unknown, ...params: unknown[]) {
    this.write('debug', message, params);
  }
  verbose(message: unknown, ...params: unknown[]) {
    this.write('verbose', message, params);
  }
  fatal(message: unknown, ...params: unknown[]) {
    this.write('fatal', message, params);
  }

  /** Nest passes the logger name last; error() may pass a stack before it. */
  private write(level: NestLogLevel, message: unknown, params: unknown[]) {
    const fields: Record<string, unknown> = {};
    let rest = params;
    const last = params.at(-1);
    if (typeof last === 'string' && !looksLikeStack(last)) {
      fields.context = last;
      rest = params.slice(0, -1);
    }
    if (looksLikeStack(rest[0])) fields.stack = rest[0];

    let msg: string | undefined;
    if (message instanceof Error) {
      msg = message.message;
      fields.stack ??= message.stack;
    } else if (message !== null && typeof message === 'object') {
      Object.assign(fields, message);
    } else {
      msg = String(message);
    }
    this.pino[LEVELS[level]](fields, msg);
  }
}
