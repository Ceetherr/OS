import type { CampaignData, NetworkTopology, PuzzleDef } from '../types/campaign';
import type { VfsMap } from '../types/vfs';
import { bytesToHex, bytesToUtf8, isReadable } from './vfs';
import { resolveHost, tracePacket } from './network/simulator';
import { evaluateSqlResultRule, evaluateSqlUsesIndexRule } from './sql/client';

export function validateFlag(puzzle: PuzzleDef, submitted: string): boolean {
  if (puzzle.validation.type !== 'flag') return false;
  const clean = submitted.trim();
  const expected = puzzle.validation.expected.trim();
  return puzzle.validation.caseSensitive
    ? clean === expected
    : clean.toLowerCase() === expected.toLowerCase();
}

export function validateWorldRuleSync(
  puzzle: PuzzleDef,
  vfs: VfsMap,
  network: NetworkTopology
): boolean {
  const rule = puzzle.validation;

  if (rule.type === 'file_readable') {
    const node = vfs[rule.path];
    return Boolean(node && node.type === 'file' && isReadable(node));
  }

  if (rule.type === 'file_exists_equals') {
    const node = vfs[rule.path];
    if (!node || node.type !== 'file') return false;
    return bytesToUtf8(node.data).trim() === rule.expectedTrimmed.trim();
  }

  if (rule.type === 'file_exists_contains') {
    const node = vfs[rule.path];
    if (!node || node.type !== 'file') return false;
    return bytesToUtf8(node.data).includes(rule.expectedSubstring);
  }

  if (rule.type === 'file_header_hex') {
    const node = vfs[rule.path];
    if (!node || node.type !== 'file') return false;
    const expectedLen = rule.expectedHex.length / 2;
    if (node.data.length < rule.offset + expectedLen) return false;
    const slice = node.data.slice(rule.offset, rule.offset + expectedLen);
    return bytesToHex(slice) === rule.expectedHex.toUpperCase();
  }

  if (rule.type === 'net_reachable') {
    if (rule.targetHost === '10.42.0.2_resolve_vault') {
      const res = resolveHost(network, rule.fromNode, 'vault.helios.internal');
      return res.source === 'dns' && res.ip === '10.42.9.50';
    }
    const trace = tracePacket(
      network,
      rule.fromNode,
      rule.targetHost,
      rule.port ? 'TCP' : 'ICMP',
      rule.port
    );
    return trace.reachable;
  }

  if (rule.type === 'net_blocked') {
    const trace = tracePacket(
      network,
      rule.fromNode,
      rule.targetHost,
      rule.port ? 'TCP' : 'ICMP',
      rule.port
    );
    return !trace.reachable;
  }

  if (rule.type === 'composite_net_and_file') {
    const trace = tracePacket(network, rule.fromNode, rule.targetHost, 'TCP', rule.port);
    if (!trace.reachable || !trace.connected) return false;
    const node = vfs[rule.path];
    if (!node || node.type !== 'file') return false;
    return bytesToUtf8(node.data).includes(rule.expectedSubstring);
  }

  return false;
}

export async function validateSqlPuzzle(
  puzzle: PuzzleDef,
  campaign: CampaignData,
  userSql: string
): Promise<boolean> {
  const rule = puzzle.validation;
  if (rule.type === 'sql_result') {
    const dbSeed = campaign.databases[rule.dbPath]?.seedSql;
    if (!dbSeed) return false;
    return evaluateSqlResultRule(rule.dbPath, dbSeed, userSql, rule.expectedSql, rule.orderMatters);
  }
  if (rule.type === 'sql_uses_index') {
    const dbSeed = campaign.databases[rule.dbPath]?.seedSql;
    if (!dbSeed) return false;
    const res = await evaluateSqlUsesIndexRule(rule.dbPath, dbSeed, rule.targetQuery, rule.tableName);
    return res.passed;
  }
  return false;
}
