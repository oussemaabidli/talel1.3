import type { AppConfig } from '../config/env.js';

const priorities = { fatal: 0, error: 1, warn: 2, info: 3, debug: 4 } as const;
type LogLevel = keyof typeof priorities;
type Fields = Record<string, string | number | boolean | undefined>;

export function createLogger(config: Pick<AppConfig, 'LOG_LEVEL' | 'NODE_ENV'>) {
  const write = (level: LogLevel, message: string, fields: Fields = {}) => {
    if (priorities[level] > priorities[config.LOG_LEVEL]) return;
    const record = { timestamp: new Date().toISOString(), level, message, ...fields };
    const line = JSON.stringify(record);
    if (level === 'error' || level === 'fatal') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
  };
  return {
    info: (message: string, fields?: Fields) => write('info', message, fields),
    warn: (message: string, fields?: Fields) => write('warn', message, fields),
    error: (message: string, fields?: Fields) => write('error', message, fields),
    debug: (message: string, fields?: Fields) => write('debug', message, fields),
    fatal: (message: string, fields?: Fields) => write('fatal', message, fields),
  };
}

export type Logger = ReturnType<typeof createLogger>;
