import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const script = readFileSync(resolve(ROOT, '.github/ci/reclaim-runner-disk.sh'), 'utf8');

const dockerBlock = () => {
  const match = script.match(/if command -v docker[\s\S]*?\nfi/);
  assert.ok(match, 'cleanup script must guard its inner Docker calls');
  return match[0];
};

test('自托管 Runner 每任务回收泄漏的匿名卷、已停容器与非活跃网络（不触碰运行中生产/服务）', () => {
  const block = dockerBlock();
  const commands = [
    'docker container prune --force',
    'docker volume prune --force',
    'docker network prune --force',
    'docker image prune --force',
    'docker builder prune --all --force',
  ];
  let prior = -1;
  for (const command of commands) {
    const at = block.indexOf(command);
    assert.ok(at > prior, `${command} 必须按序存在且不能重复/缺失`);
    prior = at;
  }
  assert.match(block, /^if command -v docker/m);
  assert.equal((block.match(/^\s*docker /gm) || []).length, commands.length, '回收命令只能作用于私有内层 daemon');
  assert.ok(!/--volumes|--all\b(?=.*image prune)/su.test(block.replace('builder prune --all --force', '')), '不得用全量卷删除或删除带标签的镜像');
  assert.ok(!/docker system prune|docker rm -f|docker kill|down\s+-v|host\.docker\.internal|\/var\/run\/docker\.sock/s.test(block), '不得删运行中容器或改连宿主 Docker');
  for (const command of commands) {
    assert.match(block, new RegExp(`${command.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&').replace(/ --force$/, ' --force || true')}`));
  }
});

test('Docker 回收之后向宿主稀疏 ext4 文件系统释放空间，避免仅删文件却耗光共享宿主盘', () => {
  const dockerAt = script.indexOf('docker builder prune --all --force');
  const trimAt = script.indexOf('fstrim -v "${DATA_ROOT:-/data}"');
  assert.ok(dockerAt > 0 && trimAt > dockerAt, 'fstrim 必须位于 Docker 回收之后');
  assert.match(script, /sync\n\s+fstrim -v "\$\{DATA_ROOT:-\/data\}" \|\| true/, 'FITRIM 失败必须显式非致命以兼容不支持的文件系统');
  assert.match(script, /DATA_ROOT:-\/data/, '必须回收 Runner 的 /data 持久卷');
});
