import { describe, expect, it } from 'vitest';
import { parseInitialHostSetup } from '../src/config/host-bootstrap.js';

const validSetup = {
  NODE_ENV: 'production',
  INITIAL_HOST_SETUP_ACK: 'CREATE_THE_FIRST_TALEL_HOST',
  INITIAL_HOST_SETUP_DATABASE_URL: 'postgresql://owner:secret@db.example.test:5432/talel_server_1_1_prod?schema=public',
  INITIAL_HOST_EMAIL: ' Host@Example.tn ',
  INITIAL_HOST_PHONE: '+21612345678',
  INITIAL_HOST_PASSWORD: 'Uncommon Owner Password 2026!',
};

describe('controlled production Host bootstrap', () => {
  it('accepts an explicitly acknowledged remote production server1.1 database', () => {
    expect(parseInitialHostSetup(validSetup)).toMatchObject({
      databaseUrl: validSetup.INITIAL_HOST_SETUP_DATABASE_URL,
      emailNormalized: 'host@example.tn',
      phone: '+21612345678',
      password: validSetup.INITIAL_HOST_PASSWORD,
    });
  });

  it('rejects development mode, a missing acknowledgement, local databases, and non-production targets', () => {
    expect(() => parseInitialHostSetup({ ...validSetup, NODE_ENV: 'development' })).toThrow('NODE_ENV=production');
    expect(() => parseInitialHostSetup({ ...validSetup, INITIAL_HOST_SETUP_ACK: '' })).toThrow('CREATE_THE_FIRST_TALEL_HOST');
    expect(() => parseInitialHostSetup({ ...validSetup, INITIAL_HOST_SETUP_DATABASE_URL: 'postgresql://owner:secret@127.0.0.1:5432/talel_server_1_1_prod' })).toThrow('remote server1.1 production');
    expect(() => parseInitialHostSetup({ ...validSetup, INITIAL_HOST_SETUP_DATABASE_URL: 'postgresql://owner:secret@db.example.test:5432/talel_server_1_1_dev' })).toThrow('remote server1.1 production');
  });

  it('rejects password or contact values that do not meet the initial setup policy', () => {
    expect(() => parseInitialHostSetup({ ...validSetup, INITIAL_HOST_PASSWORD: 'password123456' })).toThrow('common password');
    expect(() => parseInitialHostSetup({ ...validSetup, INITIAL_HOST_PHONE: '12345678' })).toThrow();
  });
});
