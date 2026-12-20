#!/usr/bin/env node
// Operations on the dedicated execution VM only; this script never accepts program source.
import { closeSync, existsSync, fchownSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  JudgeDeploymentError,
  acquireJudgeStartLock,
  checkJudgeConfigurationFile,
  legacyGatewayName,
  startJudgeServices,
  validateLegacyGateway,
  validateJudgeHost,
} from './judge0-selfhost-lib.mjs';

const directory = fileURLToPath(new URL('../deploy/judge0/', import.meta.url));
const configFile = resolve(directory, 'judge0.conf');
const args = process.argv.slice(2);
const action = args[0] ?? '--check';
let releaseStartLock;
const fail = (message) => {
  console.error(`FAIL ${message}`);
  process.exitCode = 1;
};
const docker = (parameters, timeout = 15_000) => {
  const result = spawnSync('docker', parameters, {
    encoding: 'utf8',
    timeout,
    maxBuffer: 1_048_576,
    cwd: directory,
    windowsHide: true,
    // Keep the kernel lock held if this parent exits while a Docker operation is still running.
    stdio: releaseStartLock
      ? ['pipe', 'pipe', 'pipe', releaseStartLock.descriptor]
      : ['pipe', 'pipe', 'pipe'],
  });
  // Raw Docker output can contain environment values. Only internal checks inspect it.
  if (result.status !== 0 || result.error)
    throw new JudgeDeploymentError('Docker命令失败；请检查守护进程、Compose版本或VM运维日志');
  return result.stdout.trim();
};
function hostCheck() {
  if (process.platform !== 'linux' || process.arch !== 'x64')
    throw new JudgeDeploymentError('需要专用Linux x86_64虚拟机；本机不启动Judge0执行器');
  if (!existsSync('/sys/fs/cgroup/memory') || existsSync('/sys/fs/cgroup/cgroup.controllers'))
    throw new JudgeDeploymentError('需要cgroup v1；请按官方部署说明配置VM并重启后再检查');
  if (process.env.DOCKER_HOST && !process.env.DOCKER_HOST.startsWith('unix://'))
    throw new JudgeDeploymentError('请在专用VM使用本地Docker unix socket，拒绝远程Docker主机');
  validateJudgeHost({
    platform: process.platform,
    arch: process.arch,
    hasV1Memory: existsSync('/sys/fs/cgroup/memory'),
    hasV2Controllers: existsSync('/sys/fs/cgroup/cgroup.controllers'),
    dockerHost: process.env.DOCKER_HOST,
    context: JSON.parse(docker(['context', 'inspect'])),
    daemon: docker(['info', '--format', '{{.OSType}}|{{.Architecture}}|{{.CgroupVersion}}']),
    composeVersion: docker(['compose', 'version', '--short']),
  });
  console.log('PASS 专用VM平台、cgroup和本地Docker检查通过');
}
function checkConfig(repair) {
  checkJudgeConfigurationFile(configFile, readFileSync(resolve(directory, 'judge0.conf.example'), 'utf8'), {
    repair,
  });
  console.log('PASS 私有配置格式、权限与执行器读取条件通过；未输出凭证');
}
function inspectLegacyGateway() {
  const result = spawnSync(
    'docker',
    [
      'inspect',
      '--format',
      '{"labels":{{json .Config.Labels}},"ports":{{json .HostConfig.PortBindings}},"running":{{json .State.Running}},"image":{{json .Config.Image}}}',
      legacyGatewayName,
    ],
    {
      encoding: 'utf8',
      timeout: 15_000,
      maxBuffer: 65_536,
      cwd: directory,
      stdio: releaseStartLock
        ? ['pipe', 'pipe', 'pipe', releaseStartLock.descriptor]
        : ['pipe', 'pipe', 'pipe'],
    },
  );
  if (result.error) throw new JudgeDeploymentError('Docker独立代理查询失败；未变更现有服务');
  if (result.status !== 0) return null;
  const state = JSON.parse(result.stdout);
  validateLegacyGateway(state);
  return state;
}
try {
  if (
    !['--check', '--init', '--start'].includes(action) ||
    args.some((arg, index) => index > 0 && (arg !== '--dedicated-vm' || action !== '--start')) ||
    args.length > 2
  ) {
    console.error('用法: node scripts/judge0-selfhost.mjs --check | --init | --start --dedicated-vm');
    process.exitCode = 2;
  } else if (action === '--init') {
    if (existsSync(configFile)) throw new JudgeDeploymentError('私有配置已存在，未覆盖任何凭证');
    let template = readFileSync(resolve(directory, 'judge0.conf.example'), 'utf8');
    for (const key of [
      'AUTHN_TOKEN',
      'AUTHZ_TOKEN',
      'REDIS_PASSWORD',
      'POSTGRES_PASSWORD',
      'SECRET_KEY_BASE',
    ])
      template = template.replace(new RegExp(`^${key}=$`, 'm'), `${key}=${randomBytes(32).toString('hex')}`);
    const descriptor = openSync(configFile, 'wx', 0o600);
    try {
      writeFileSync(descriptor, template);
      if (process.platform === 'linux' && process.getuid?.() === 0) fchownSync(descriptor, 1000, 1000);
    } finally {
      closeSync(descriptor);
    }
    console.log(
      'PASS 私有judge0.conf已创建（权限600）；凭证未输出，请通过安全编辑器读取AUTHN_TOKEN并填写应用config.yaml',
    );
  } else {
    if (action === '--start' && !args.includes('--dedicated-vm'))
      throw new JudgeDeploymentError('启动特权执行器需显式参数--dedicated-vm，确认这是独立的判题VM');
    hostCheck();
    if (action === '--check' && existsSync(configFile)) checkConfig(false);
    if (action === '--start') {
      releaseStartLock = acquireJudgeStartLock(resolve(directory, '.startup.lock'));
      checkConfig(true);
      const compose = [
        'compose',
        '--project-name',
        'study-judge0',
        '--file',
        resolve(directory, 'compose.yaml'),
      ];
      docker([...compose, 'config', '--quiet']);
      const legacy = inspectLegacyGateway();
      console.log('正在拉取固定上游与基础镜像；不会输出Compose展开配置或认证信息');
      docker(['pull', 'judge0/judge0:1.13.1'], 600_000);
      docker([...compose, 'pull', '--ignore-buildable'], 600_000);
      console.log('正在构建本地兼容镜像；私有配置和备份不进入构建上下文');
      docker([...compose, 'build'], 600_000);
      console.log('正在启动有资源上限的独立判题服务');
      startJudgeServices(docker, compose, legacy);
      console.log(
        'PASS API认证、版本队列执行器与回环代理已就绪；请配置VM HTTPS，再运行check-judge0.mjs --smoke验证实际编译',
      );
    }
  }
} catch (error) {
  // Only static local messages are emitted; unknown fs/JSON errors may embed paths or file contents.
  const message =
    error instanceof JudgeDeploymentError
      ? error.message
      : '操作失败，请检查VM条件和私有配置文件；原始错误已隐藏';
  fail(message);
} finally {
  releaseStartLock?.();
}
