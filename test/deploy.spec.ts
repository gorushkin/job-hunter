import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const deployScript = resolve('scripts/deploy.sh');

function runDeploy(previous: boolean, failNew: boolean) {
  const dir = mkdtempSync(join(tmpdir(), 'job-hunter-deploy-'));
  const bin = join(dir, 'bin');
  const log = join(dir, 'docker.log');
  mkdirSync(bin);
  const docker = join(bin, 'docker');
  writeFileSync(docker, `#!/bin/sh
printf '%s|%s\n' "\${JOB_HUNTER_IMAGE:-}" "$*" >> "$MOCK_LOG"
case " $* " in
  *" up "*)
    if [ "\${JOB_HUNTER_IMAGE:-}" = "$MOCK_FAIL_IMAGE" ]; then exit 1; fi
    ;;
esac
`);
  chmodSync(docker, 0o755);
  writeFileSync(join(dir, 'compose.prod.yaml'), 'services: {}\n');
  writeFileSync(join(dir, '.env.next'), "NATS_URL='nats://new:4222'\n");
  if (previous) {
    writeFileSync(join(dir, '.env'), "NATS_URL='nats://old:4222'\n");
    writeFileSync(join(dir, '.image'), 'image:old\n');
  }
  const result = spawnSync('bash', [deployScript, 'image:new'], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      MOCK_LOG: log,
      MOCK_FAIL_IMAGE: failNew ? 'image:new' : '',
    },
  });
  const read = (name: string) => readFileSync(join(dir, name), 'utf8');
  return { result, read, log: readFileSync(log, 'utf8') };
}

describe('deployment script', () => {
  it('records a healthy new image and environment', () => {
    const run = runDeploy(true, false);
    expect(run.result.status).toBe(0);
    expect(run.read('.image')).toBe('image:new\n');
    expect(run.read('.env')).toContain('nats://new:4222');
    expect(run.log).toContain('image:new|compose');
  });

  it('restores previous image and environment after failed healthcheck', () => {
    const run = runDeploy(true, true);
    expect(run.result.status).not.toBe(0);
    expect(run.read('.image')).toBe('image:old\n');
    expect(run.read('.env')).toContain('nats://old:4222');
    expect(run.log).toContain('image:old|compose');
  });

  it('reports that a first failed release cannot roll back', () => {
    const run = runDeploy(false, true);
    expect(run.result.status).not.toBe(0);
    expect(run.result.stderr).toContain('No previous image and environment');
  });
});
