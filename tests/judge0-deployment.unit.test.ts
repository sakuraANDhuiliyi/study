import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chmodSync,
  copyFileSync,
  fstatSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { parse as parseYaml } from 'yaml';
import {
  JudgeDeploymentError,
  acquireJudgeStartLock,
  checkJudgeConfigurationFile,
  ownershipAction,
  supportsComposeVersion,
  startJudgeServices,
  validateLegacyGateway,
  validateJudgeConfiguration,
  validateJudgeHost,
} from '../scripts/judge0-selfhost-lib.mjs';

const reference = readFileSync('deploy/judge0/judge0.conf.example', 'utf8');
const privateFixture = reference.replace(
  /^(AUTHN_TOKEN|AUTHZ_TOKEN|REDIS_PASSWORD|POSTGRES_PASSWORD|SECRET_KEY_BASE)=$/gm,
  (() => {
    let index = 0;
    return (_: string, key: string) => `${key}=${'abcde'[index++].repeat(64)}`;
  })(),
);
const host = {
  platform: 'linux',
  arch: 'x64',
  hasV1Memory: true,
  hasV2Controllers: false,
  dockerHost: '',
  context: [{ Endpoints: { docker: { Host: 'unix:///var/run/docker.sock' } } }],
  daemon: 'linux|x86_64|1',
  composeVersion: '5.6.0',
};
const temporary = () => mkdtempSync(join(tmpdir(), 'judge0-deployment-'));
const legacyGateway = {
  running: true,
  image: 'nginx:1.30.5-alpine',
  labels: {
    'com.docker.compose.project': 'study-judge0-gateway',
    'com.docker.compose.service': 'gateway',
  },
  ports: { '8080/tcp': [{ HostIp: '127.0.0.1', HostPort: '2358' }] },
};

async function ruby(code: string, args: string[] = [], input = '') {
  const child = spawn(
    'ruby',
    [
      '-r',
      resolve('deploy/judge0/healthcheck.rb'),
      '-r',
      resolve('deploy/judge0/patch-image.rb'),
      '-e',
      code,
      ...args,
    ],
    { env: { PATH: process.env.PATH, LANG: 'C' }, stdio: ['pipe', 'pipe', 'pipe'] },
  );
  const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => (stdout += chunk));
  child.stderr.on('data', (chunk) => (stderr += chunk));
  child.stdin.end(input);
  try {
    const status = await new Promise<number | null>((done, reject) => {
      child.once('exit', done);
      child.once('error', reject);
    });
    return { status, stdout, stderr };
  } finally {
    clearTimeout(timer);
  }
}

test('部署接受当前Compose v2/v5且拒绝旧版、非Linux、cgroup v2和远程Docker', () => {
  for (const version of ['2.20.0', '2.39.3', 'v5.6.0', '5.6.0-desktop.1', '5.0.0+sdk'])
    assert.equal(supportsComposeVersion(version), true);
  for (const version of ['1.29.2', '2.19.9', '3.0.0', '5.6', '5.6.0 secret-value', '5.6.0\n'])
    assert.equal(supportsComposeVersion(version), false);
  assert.doesNotThrow(() => validateJudgeHost(host));
  for (const changed of [
    { platform: 'darwin' },
    { arch: 'arm64' },
    { hasV1Memory: false },
    { hasV2Controllers: true },
    { dockerHost: 'tcp://fixture-secret.invalid:2376' },
    { context: [{ Endpoints: { docker: { Host: 'ssh://fixture-secret.invalid' } } }] },
    { context: [host.context[0], host.context[0]] },
    { daemon: 'linux|x86_64|2' },
    { daemon: 'linux|aarch64|1' },
    { composeVersion: '1.29.2' },
  ]) {
    assert.throws(
      () => validateJudgeHost({ ...host, ...changed }),
      (error: unknown) => {
        assert.ok(error instanceof JudgeDeploymentError);
        assert.doesNotMatch(error.message, /fixture-secret/);
        return true;
      },
    );
  }
});

test('私有配置禁止凭证复用、shell表达式、未知字段和危险资源覆盖；错误不回显内容', () => {
  assert.doesNotThrow(() => validateJudgeConfiguration(privateFixture, reference));
  for (const text of [
    privateFixture.replace('COUNT=2', 'COUNT=200'),
    privateFixture.replace('ENABLE_NETWORK=false', 'ENABLE_NETWORK=true'),
    privateFixture.replace('MAX_QUEUE_SIZE=32', 'MAX_QUEUE_SIZE=32000'),
    privateFixture.replace('POSTGRES_HOST=db', 'POSTGRES_HOST=$(fixture-secret)'),
    privateFixture + '\nCOUNT=2\n',
    privateFixture + '\nUNKNOWN=fixture-secret\n',
    privateFixture.replace(/^AUTHZ_TOKEN=.*$/m, 'AUTHZ_TOKEN='),
    privateFixture.replace(/^AUTHZ_TOKEN=.*$/m, `AUTHZ_TOKEN=${'a'.repeat(64)}`),
    privateFixture + '#'.repeat(16_385),
  ]) {
    assert.throws(
      () => validateJudgeConfiguration(text, reference),
      (error: unknown) => {
        assert.ok(error instanceof JudgeDeploymentError);
        assert.doesNotMatch(error.message, /fixture-secret|a{64}|b{64}/);
        return true;
      },
    );
  }
});

test('文件校验保持凭证字节，拒绝公开权限、符号链接、硬链接和FIFO', () => {
  const directory = temporary();
  try {
    const file = join(directory, 'private.conf');
    writeFileSync(file, privateFixture, { mode: 0o600 });
    const options = { platform: 'darwin', repair: false };
    assert.doesNotThrow(() => checkJudgeConfigurationFile(file, reference, options));
    assert.equal(readFileSync(file, 'utf8'), privateFixture);
    chmodSync(file, 0o644);
    assert.throws(() => checkJudgeConfigurationFile(file, reference, options), JudgeDeploymentError);
    chmodSync(file, 0o600);
    const symlink = join(directory, 'symlink');
    symlinkSync(file, symlink);
    assert.throws(() => checkJudgeConfigurationFile(symlink, reference, options), JudgeDeploymentError);
    const hardlink = join(directory, 'hardlink');
    linkSync(file, hardlink);
    assert.throws(() => checkJudgeConfigurationFile(file, reference, options), JudgeDeploymentError);
    const fifo = join(directory, 'fifo');
    assert.equal(spawnSync('mkfifo', [fifo]).status, 0);
    assert.throws(() => checkJudgeConfigurationFile(fifo, reference, options), JudgeDeploymentError);
    assert.equal(readFileSync(file, 'utf8'), privateFixture);
    assert.equal(ownershipAction(1000, 1000, false), 'none');
    assert.equal(ownershipAction(0, 0, true), 'repair');
    assert.throws(() => ownershipAction(0, 0, false), JudgeDeploymentError);
    assert.throws(() => ownershipAction(501, 501, true), JudgeDeploymentError);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('真实内核启动锁在辅助进程退出后仍互斥，释放后可重入；拒绝链接锁', () => {
  const directory = temporary();
  // Linux uses the deployment's actual flock utility. macOS exercises the same syscall
  // via its Python fcntl adapter; there is no mocked lock or skipped concurrency assertion.
  const run = (command: string, args: string[], options: Parameters<typeof spawnSync>[2]) =>
    process.platform === 'linux'
      ? spawnSync(command, args, options)
      : spawnSync(
          'python3',
          [
            '-c',
            'import fcntl,sys\ntry:\n fcntl.flock(3,fcntl.LOCK_EX|fcntl.LOCK_NB)\nexcept BlockingIOError:\n sys.exit(75)\n',
          ],
          options,
        );
  try {
    const path = join(directory, 'lock');
    const release = acquireJudgeStartLock(path, run);
    try {
      assert.ok(fstatSync(release.descriptor).isFile());
      assert.throws(() => acquireJudgeStartLock(path, run), /已有Judge0启动流程/);
      assert.equal(statSync(path).mode & 0o777, 0o600);
    } finally {
      release();
      release();
    }
    acquireJudgeStartLock(path, run)();
    const symlink = join(directory, 'link');
    symlinkSync(path, symlink);
    assert.throws(() => acquireJudgeStartLock(symlink, run), JudgeDeploymentError);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('代理迁移只识别既定项目、服务、镜像与回环端口；未知代理不启动也不停止服务', () => {
  assert.equal(validateLegacyGateway(null), false);
  assert.equal(validateLegacyGateway({ running: false }), false);
  assert.equal(validateLegacyGateway(legacyGateway), true);
  for (const changed of [
    { running: 'true' },
    { image: 'fixture-unrelated-app' },
    { labels: { ...legacyGateway.labels, 'com.docker.compose.project': 'fixture-unrelated-app' } },
    { labels: { ...legacyGateway.labels, 'com.docker.compose.service': 'worker' } },
    { ports: { '8080/tcp': [{ HostIp: '0.0.0.0', HostPort: '2358' }] } },
    { ports: { '8080/tcp': [{ HostIp: '127.0.0.1', HostPort: '8080' }] } },
    { ports: { ...legacyGateway.ports, '80/tcp': [] } },
  ]) {
    let called = false;
    assert.throws(
      () => startJudgeServices(() => (called = true), ['compose'], { ...legacyGateway, ...changed }),
      JudgeDeploymentError,
    );
    assert.equal(called, false);
  }
});

test('新API就绪后才切换旧代理，失败时恢复旧入口；API失败不停止旧代理', () => {
  const calls: string[][] = [];
  startJudgeServices((args: string[]) => calls.push(args), ['compose'], legacyGateway);
  assert.deepEqual(
    calls.map((args) => args.slice(1)),
    [
      ['up', '-d', '--wait', '--wait-timeout', '90', 'db', 'redis', 'server', 'workers'],
      ['--time', '10', 'study-judge0-gateway-gateway-1'],
      ['up', '-d', '--wait', '--wait-timeout', '90', 'gateway'],
    ],
  );
  const failed: string[][] = [];
  assert.throws(() =>
    startJudgeServices(
      (args: string[]) => {
        failed.push(args);
        if (args.includes('up') && args.at(-1) === 'gateway') throw new JudgeDeploymentError('Docker失败');
      },
      ['compose'],
      legacyGateway,
    ),
  );
  assert.deepEqual(failed.slice(-2), [
    ['compose', 'stop', 'gateway'],
    ['start', 'study-judge0-gateway-gateway-1'],
  ]);
  let failedApiCalls = 0;
  assert.throws(() =>
    startJudgeServices(
      () => {
        failedApiCalls++;
        throw new JudgeDeploymentError('Docker失败');
      },
      ['compose'],
      legacyGateway,
    ),
  );
  assert.equal(failedApiCalls, 1);
});

test('启动锁辅助程序失败不回显原始stderr，所有描述符关闭', () => {
  const directory = temporary();
  let descriptor = -1;
  try {
    assert.throws(
      () =>
        acquireJudgeStartLock(
          join(directory, 'lock'),
          (_command: unknown, _args: unknown, options: { stdio: number[] }) => {
            descriptor = options.stdio[3];
            assert.ok(fstatSync(descriptor).isFile());
            return { status: 1, stderr: 'fixture-secret-value' };
          },
        ),
      (error: unknown) => {
        assert.ok(error instanceof JudgeDeploymentError);
        assert.doesNotMatch(error.message, /fixture-secret/);
        return true;
      },
    );
    assert.throws(() => fstatSync(descriptor));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('两个真实CLI并发初始化仅一个成功，另一方不能覆盖已有凭证', async () => {
  const directory = temporary();
  try {
    mkdirSync(join(directory, 'scripts'));
    mkdirSync(join(directory, 'deploy/judge0'), { recursive: true });
    for (const file of ['judge0-selfhost.mjs', 'judge0-selfhost-lib.mjs'])
      copyFileSync(join('scripts', file), join(directory, 'scripts', file));
    copyFileSync('deploy/judge0/judge0.conf.example', join(directory, 'deploy/judge0/judge0.conf.example'));
    const start = () =>
      new Promise<{ code: number | null; output: string }>((done, reject) => {
        const child = spawn(process.execPath, [join(directory, 'scripts/judge0-selfhost.mjs'), '--init']);
        let output = '';
        child.stdout.on('data', (chunk) => (output += chunk));
        child.stderr.on('data', (chunk) => (output += chunk));
        child.once('error', reject);
        child.once('exit', (code) => done({ code, output }));
      });
    const results = await Promise.all([start(), start()]);
    assert.deepEqual(results.map((result) => result.code).sort(), [0, 1]);
    const text = readFileSync(join(directory, 'deploy/judge0/judge0.conf'), 'utf8');
    assert.doesNotThrow(() => validateJudgeConfiguration(text, reference));
    const values = text.match(/[a-f0-9]{64}/g) ?? [];
    assert.equal(new Set(values).size, 5);
    assert.ok(results.every((result) => values.every((value) => !result.output.includes(value))));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('Compose只有非特权代理发布回环端口，判题与数据库保持内部网络且启动等待实际健康', () => {
  const config = parseYaml(readFileSync('deploy/judge0/compose.yaml', 'utf8'), { merge: true });
  for (const name of ['server', 'workers', 'db', 'redis']) {
    assert.deepEqual(config.services[name].networks, ['isolated']);
    assert.equal(config.services[name].ports, undefined);
  }
  assert.equal(config.networks.isolated.internal, true);
  assert.deepEqual(config.services.gateway.networks, ['isolated', 'gateway_access']);
  assert.deepEqual(config.services.gateway.ports, ['127.0.0.1:2358:8080']);
  assert.equal(config.services.gateway.privileged, undefined);
  assert.equal(config.services.gateway.read_only, true);
  assert.equal(config.services.gateway.user, '101:101');
  assert.deepEqual(config.services.gateway.cap_drop, ['ALL']);
  assert.equal(config.services.gateway.depends_on.server.condition, 'service_healthy');
  assert.deepEqual(config.services.server.healthcheck.test, ['CMD', 'ruby', '/study/healthcheck.rb']);
  const nginx = readFileSync('deploy/judge0/gateway.nginx.conf', 'utf8');
  for (const directive of ['client_body', 'proxy', 'fastcgi', 'uwsgi', 'scgi'])
    assert.match(nginx, new RegExp(`${directive}_temp_path /tmp/`));
  assert.match(nginx, /resolver 127\.0\.0\.11 valid=10s ipv6=off/);
  assert.match(nginx, /proxy_next_upstream off/);
  assert.match(nginx, /proxy_set_header X-Auth-User ""/);
});

test('Git与应用构建排除私有配置及备份；Judge镜像构建只允许固定公开文件', () => {
  const paths = [
    'deploy/judge0/judge0.conf',
    'deploy/judge0/judge0.conf.before-owner-fix',
    'deploy/judge0/judge0.conf.bak',
    'deploy/judge0/judge0.conf.example',
  ];
  const ignored = spawnSync('git', ['check-ignore', '--no-index', '--stdin'], {
    input: paths.join('\n') + '\n',
    encoding: 'utf8',
  });
  assert.equal(ignored.status, 0);
  assert.deepEqual(ignored.stdout.trim().split('\n'), paths.slice(0, 3));
  const dockerignore = readFileSync('.dockerignore', 'utf8').split('\n');
  assert.ok(dockerignore.includes('deploy/judge0/judge0.conf.*'));
  assert.ok(dockerignore.includes('!deploy/judge0/judge0.conf.example'));
  const allowed = readFileSync('deploy/judge0/.dockerignore', 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('!'))
    .map((line) => line.slice(1));
  assert.deepEqual(
    allowed.sort(),
    [
      'Dockerfile',
      'config-guard.rb',
      'healthcheck.rb',
      'judge0.conf.example',
      'patch-image.rb',
      'server-bootstrap.sh',
      'worker-bootstrap.sh',
    ].sort(),
  );
  const dockerfile = readFileSync('deploy/judge0/Dockerfile', 'utf8');
  assert.match(dockerfile, /^FROM judge0\/judge0:1\.13\.1$/m);
  assert.match(dockerfile, /^USER judge0$/m);
  assert.doesNotMatch(dockerfile, /COPY \.|judge0\.conf\s/);
});

test('Ruby运行时配置检查与Node一致，并拒绝链接和权限放宽', async () => {
  const directory = temporary();
  try {
    const file = join(directory, 'private');
    const ref = join(directory, 'reference');
    writeFileSync(file, privateFixture, { mode: 0o600 });
    writeFileSync(ref, reference);
    const check =
      'begin; StudyJudgeConfig.read(ARGV[0],ARGV[1],expected_uid:Process.uid); puts "VALID"; rescue StandardError; puts "INVALID"; end';
    assert.equal((await ruby(check, [file, ref])).stdout.trim(), 'VALID');
    chmodSync(file, 0o644);
    assert.equal((await ruby(check, [file, ref])).stdout.trim(), 'INVALID');
    chmodSync(file, 0o600);
    const linked = join(directory, 'linked');
    symlinkSync(file, linked);
    assert.equal((await ruby(check, [linked, ref])).stdout.trim(), 'INVALID');
    writeFileSync(file, privateFixture.replace('COUNT=2', 'COUNT=200'));
    assert.equal((await ruby(check, [file, ref])).stdout.trim(), 'INVALID');
    writeFileSync(file, privateFixture.replace(/^AUTHZ_TOKEN=.*$/m, `AUTHZ_TOKEN=${'a'.repeat(64)}`));
    assert.equal((await ruby(check, [file, ref])).stdout.trim(), 'INVALID');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('Ruby补丁先验证全部上游文件；身份修复与日志隐藏都生效，失败时无部分写入', async () => {
  const directory = temporary();
  try {
    mkdirSync(join(directory, 'app/controllers'), { recursive: true });
    mkdirSync(join(directory, 'scripts'));
    const original = {
      'app/controllers/health_controller.rb':
        'class HealthController\n  Resque.workers.first.try(:prune_dead_workers)\nend\n',
      'scripts/server': '#!/bin/bash\nexport | sudo tee /api/environment\n',
      'scripts/workers': '#!/bin/bash\nexport | sudo tee /api/environment\n',
    };
    for (const [path, text] of Object.entries(original)) writeFileSync(join(directory, path), text);
    const patch =
      'begin; StudyJudgeImage.patch(ARGV[0]); puts "PATCHED"; rescue StandardError; puts "REFUSED"; end';
    assert.equal((await ruby(patch, [directory])).stdout.trim(), 'PATCHED');
    assert.match(
      readFileSync(join(directory, 'app/controllers/health_controller.rb'), 'utf8'),
      /Resque::Worker.new\("\*"\).prune_dead_workers/,
    );
    for (const name of ['server', 'workers'])
      assert.match(
        readFileSync(join(directory, 'scripts', name), 'utf8'),
        /tee \/api\/environment >\/dev\/null/,
      );
    for (const [path, text] of Object.entries(original)) writeFileSync(join(directory, path), text);
    writeFileSync(join(directory, 'scripts/workers'), 'changed-upstream-source');
    assert.equal((await ruby(patch, [directory])).stdout.trim(), 'REFUSED');
    assert.equal(readFileSync(join(directory, 'scripts/server'), 'utf8'), original['scripts/server']);
    assert.equal(
      readFileSync(join(directory, 'app/controllers/health_controller.rb'), 'utf8'),
      original['app/controllers/health_controller.rb'],
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('Ruby健康检查拒绝错误版本、其他队列、暂停与畸形计数，繁忙执行器仍可用', async () => {
  const worker = { queue: '1.13.1', available: 2, paused: 0, idle: 2, working: 0, size: 0 };
  const cases = [
    [{ version: '1.13.1' }, [worker]],
    [{ version: '1.13.1' }, [{ ...worker, idle: 0, working: 2 }]],
    [{ version: '1.13.0' }, [worker]],
    [{ version: '1.13.1' }, [{ ...worker, queue: 'default' }]],
    [{ version: '1.13.1' }, [{ ...worker, paused: 2 }]],
    [{ version: '1.13.1' }, [{ ...worker, available: '2' }]],
    [{ version: '1.13.1' }, [{ ...worker, size: -1 }]],
    [{ version: '1.13.1' }, []],
  ];
  const result = await ruby(
    'puts JSON.generate(JSON.parse(STDIN.read).map { |a,w| StudyJudgeHealth.ready?(a,w) })',
    [],
    JSON.stringify(cases),
  );
  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout), [true, true, false, false, false, false, false, false]);
});

test('真实HTTP协议验证Ruby健康探测鉴权，拒绝重定向与超大正文，不外泄响应内容', async () => {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    assert.equal(request.headers['x-auth-token'], 'fixture-only-token');
    requests.push(request.url || '');
    if (request.url === '/about') response.end(JSON.stringify({ version: '1.13.1' }));
    else if (request.url === '/redirect') {
      response.writeHead(302, { Location: '/leak' });
      response.end('fixture-only-private-body');
    } else if (request.url === '/large') response.end('fixture-only-private-body'.repeat(5000));
    else response.end('{not-json fixture-only-private-body');
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  try {
    const code =
      'begin; result=StudyJudgeHealth.json(ARGV[0],{"AUTHN_HEADER"=>"X-Auth-Token","AUTHN_TOKEN"=>"fixture-only-token"},port:ARGV[1].to_i); puts JSON.generate(result); rescue StandardError; puts "REFUSED"; end';
    const good = await ruby(code, ['/about', String(address.port)]);
    assert.deepEqual(JSON.parse(good.stdout), { version: '1.13.1' });
    for (const path of ['/redirect', '/large', '/invalid']) {
      const result = await ruby(code, [path, String(address.port)]);
      assert.equal(result.stdout.trim(), 'REFUSED');
      assert.doesNotMatch(result.stdout + result.stderr, /fixture-only-private-body|fixture-only-token/);
    }
    assert.equal(requests.includes('/leak'), false);
  } finally {
    await new Promise<void>((done, reject) => server.close((error) => (error ? reject(error) : done())));
  }
});
