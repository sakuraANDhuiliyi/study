import { closeSync, constants, fchownSync, fstatSync, openSync, readSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

export class JudgeDeploymentError extends Error {}
const fail = (message) => {
  throw new JudgeDeploymentError(message);
};

export function supportsComposeVersion(version) {
  const match = /^v?(2|5)\.(\d+)\.(\d+)(?:[-+][A-Za-z0-9.-]+)?$/.exec(version);
  return !!match && (match[1] === '5' || Number(match[2]) >= 20);
}

export function validateJudgeHost(facts) {
  if (facts.platform !== 'linux' || facts.arch !== 'x64')
    fail('需要专用Linux x86_64虚拟机；本机不启动Judge0执行器');
  if (!facts.hasV1Memory || facts.hasV2Controllers)
    fail('需要cgroup v1；请按官方部署说明配置VM并重启后再检查');
  if (facts.dockerHost && !facts.dockerHost.startsWith('unix://'))
    fail('请在专用VM使用本地Docker unix socket，拒绝远程Docker主机');
  if (
    !Array.isArray(facts.context) ||
    facts.context.length !== 1 ||
    !facts.context[0]?.Endpoints?.docker?.Host?.startsWith('unix://')
  )
    fail('仅允许专用VM的本地Docker上下文');
  if (!/^linux\|(x86_64|amd64)\|1$/.test(facts.daemon)) fail('Docker守护进程需要Linux x86_64与cgroup v1');
  if (!supportsComposeVersion(facts.composeVersion)) fail('需要Docker Compose v2.20或更新v2版本，或v5');
}

export function parseJudgeConfiguration(text) {
  if (Buffer.byteLength(text, 'utf8') > 16_384) fail('judge0.conf不得超过16KiB');
  const values = Object.create(null);
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const item = /^([A-Z][A-Z0-9_]*)=([A-Za-z0-9_.:-]*)$/.exec(line);
    if (!item || item[1] in values) fail('judge0.conf格式无效或存在重复字段；不要使用shell表达式');
    values[item[1]] = item[2];
  }
  return values;
}

export function validateJudgeConfiguration(text, referenceText) {
  const values = parseJudgeConfiguration(text);
  const reference = parseJudgeConfiguration(referenceText);
  const keys = Object.keys(reference);
  if (Object.keys(values).length !== keys.length || Object.keys(values).some((key) => !(key in reference)))
    fail('judge0.conf含缺失或未知字段，请使用部署模板中的配置项');
  const secretKeys = ['AUTHN_TOKEN', 'AUTHZ_TOKEN', 'REDIS_PASSWORD', 'POSTGRES_PASSWORD', 'SECRET_KEY_BASE'];
  for (const key of secretKeys)
    if (!/^[a-f0-9]{64,128}$/.test(values[key] ?? '')) fail('请先运行--init生成独立的强凭证');
  if (new Set(secretKeys.map((key) => values[key])).size !== secretKeys.length)
    fail('请为各服务使用独立凭证，不要复用认证、数据库或Redis密钥');
  for (const key of keys)
    if (reference[key] && values[key] !== reference[key])
      fail('资源或服务设置偏离受审查模板，请恢复模板配置');
  return values;
}

export function ownershipAction(fileUid, processUid, repair) {
  if (fileUid === 1000) return 'none';
  if (repair && processUid === 0) return 'repair';
  fail('judge0.conf需要由UID1000持有；请在专用VM以root运行--start安全修正，保持权限600');
}

export function checkJudgeConfigurationFile(
  path,
  referenceText,
  { repair = false, platform = process.platform, uid = process.getuid?.() } = {},
) {
  let descriptor;
  try {
    // Never follow a link or block on a FIFO; ownership is changed through the checked descriptor.
    descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(descriptor);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16_384 || (stat.mode & 0o777) !== 0o600)
      fail('judge0.conf必须为权限600且无链接的普通文件，不超过16KiB');
    const buffer = Buffer.alloc(16_385);
    const bytes = readSync(descriptor, buffer, 0, buffer.length, 0);
    const afterRead = fstatSync(descriptor);
    if (afterRead.nlink !== 1 || afterRead.size !== stat.size || afterRead.mtimeMs !== stat.mtimeMs)
      fail('judge0.conf在检查期间发生变化；请完成编辑后重试');
    const values = validateJudgeConfiguration(buffer.subarray(0, bytes).toString('utf8'), referenceText);
    if (platform === 'linux' && ownershipAction(stat.uid, uid, repair) === 'repair') {
      fchownSync(descriptor, 1000, 1000);
      const repaired = fstatSync(descriptor);
      if (repaired.uid !== 1000 || (repaired.mode & 0o777) !== 0o600)
        fail('judge0.conf所有权修正失败；未放宽私有文件权限');
    }
    return values;
  } catch (error) {
    if (error instanceof JudgeDeploymentError) throw error;
    fail('judge0.conf读取或权限检查失败；原始文件错误已隐藏');
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

export function acquireJudgeStartLock(path, run = spawnSync) {
  let descriptor;
  try {
    descriptor = openSync(
      path,
      constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      0o600,
    );
    const stat = fstatSync(descriptor);
    if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o777) !== 0o600)
      fail('启动锁必须为权限600且无链接的普通文件');
    if (process.getuid?.() === 0 && stat.uid === 0) fchownSync(descriptor, 1000, 1000);
    // flock(2) locks the shared open-file description. The parent retains this descriptor
    // after the short helper exits; closing it releases the lock, including on process exit.
    const result = run('flock', ['--nonblock', '--conflict-exit-code', '75', '3'], {
      stdio: ['ignore', 'pipe', 'pipe', descriptor],
      timeout: 5000,
    });
    if (result.status === 75) fail('已有Judge0启动流程在运行；未重复拉取、构建或重建服务');
    if (result.status !== 0 || result.error) fail('需要专用VM的flock工具以防止并发启动');
    const locked = descriptor;
    descriptor = undefined;
    let released = false;
    const release = () => {
      if (!released) {
        released = true;
        closeSync(locked);
      }
    };
    Object.defineProperty(release, 'descriptor', { value: locked });
    return release;
  } catch (error) {
    if (error instanceof JudgeDeploymentError) throw error;
    fail('启动锁检查失败；未修改现有服务');
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

export const legacyGatewayName = 'study-judge0-gateway-gateway-1';

export function validateLegacyGateway(state) {
  if (state == null || state.running === false) return false;
  const ports = state.ports;
  if (
    state.running !== true ||
    state.labels?.['com.docker.compose.project'] !== 'study-judge0-gateway' ||
    state.labels?.['com.docker.compose.service'] !== 'gateway' ||
    state.image !== 'nginx:1.30.5-alpine' ||
    !ports ||
    Object.keys(ports).length !== 1 ||
    !Array.isArray(ports['8080/tcp']) ||
    ports['8080/tcp'].length !== 1 ||
    ports['8080/tcp'][0].HostIp !== '127.0.0.1' ||
    ports['8080/tcp'][0].HostPort !== '2358'
  )
    fail('独立代理与受审查迁移条件不符；请先核对其归属和端口');
  return true;
}

export function startJudgeServices(docker, compose, legacy) {
  const migrate = validateLegacyGateway(legacy);
  docker(
    [...compose, 'up', '-d', '--wait', '--wait-timeout', '90', 'db', 'redis', 'server', 'workers'],
    120_000,
  );
  if (migrate) docker(['stop', '--time', '10', legacyGatewayName], 20_000);
  try {
    docker([...compose, 'up', '-d', '--wait', '--wait-timeout', '90', 'gateway'], 120_000);
  } catch (error) {
    if (migrate) {
      try {
        docker([...compose, 'stop', 'gateway'], 20_000);
        docker(['start', legacyGatewayName], 20_000);
      } catch {
        fail('代理切换失败且恢复未完成；请在VM核对现有代理状态');
      }
    }
    throw error;
  }
}
