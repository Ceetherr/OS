import type { FirewallRule, HttpEndpoint, NetworkNode, NetworkTopology, RouteEntry } from '../../types/campaign';

export interface CidrInfo {
  network: string;
  broadcast: string;
  firstHost: string;
  lastHost: string;
  maskStr: string;
  totalAddresses: number;
}

export interface HopStep {
  nodeId: string;
  nodeLabel: string;
  ip: string;
  action: 'ORIGIN' | 'ROUTE' | 'PASS' | 'DROP' | 'REFUSED' | 'DELIVERED';
  detail: string;
}

export interface TraceResult {
  fromNode: string;
  targetInput: string;
  resolvedIp: string | null;
  dnsSource: 'hosts' | 'dns' | 'ip' | 'failed';
  reachable: boolean;   // Packet arrived at target node past router firewalls
  connected: boolean;   // Target service port accepted connection
  rttMs: number;
  hops: HopStep[];
  summary: string;
}

export interface HttpResponse {
  ok: boolean;
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  error?: string;
}

export function isValidIpv4(ip: string): boolean {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => {
    if (!/^\d+$/.test(p)) return false;
    const n = Number(p);
    return n >= 0 && n <= 255;
  });
}

export function ipToInt(ip: string): number {
  const parts = ip.trim().split('.').map(Number);
  return (
    ((parts[0] & 0xff) << 24) |
    ((parts[1] & 0xff) << 16) |
    ((parts[2] & 0xff) << 8) |
    (parts[3] & 0xff)
  ) >>> 0;
}

export function intToIp(num: number): string {
  return [
    (num >>> 24) & 0xff,
    (num >>> 16) & 0xff,
    (num >>> 8) & 0xff,
    num & 0xff,
  ].join('.');
}

export function maskFromPrefix(prefix: number): number {
  if (prefix <= 0) return 0;
  if (prefix >= 32) return 0xffffffff >>> 0;
  return (0xffffffff << (32 - prefix)) >>> 0;
}

export function getCidrInfo(ip: string, prefix: number): CidrInfo {
  const clamped = Math.max(0, Math.min(32, prefix));
  const maskInt = maskFromPrefix(clamped);
  const ipInt = isValidIpv4(ip) ? ipToInt(ip) : 0;
  const netInt = (ipInt & maskInt) >>> 0;
  const bcastInt = (netInt | (~maskInt >>> 0)) >>> 0;
  const total = Math.pow(2, 32 - clamped);
  const firstInt = clamped >= 31 ? netInt : (netInt + 1) >>> 0;
  const lastInt = clamped >= 31 ? bcastInt : (bcastInt - 1) >>> 0;

  return {
    network: intToIp(netInt),
    broadcast: intToIp(bcastInt),
    firstHost: intToIp(firstInt),
    lastHost: intToIp(lastInt),
    maskStr: intToIp(maskInt),
    totalAddresses: total,
  };
}

export function cidrContains(cidr: string, ip: string): boolean {
  if (!isValidIpv4(ip)) return false;
  if (cidr === 'ANY' || cidr === '0.0.0.0/0') return true;
  const [netIp, prefixStr] = cidr.includes('/') ? cidr.split('/') : [cidr, '32'];
  if (!isValidIpv4(netIp)) return false;
  const prefix = Number(prefixStr);
  if (Number.isNaN(prefix)) return false;
  const mask = maskFromPrefix(prefix);
  return ((ipToInt(netIp) & mask) >>> 0) === ((ipToInt(ip) & mask) >>> 0);
}

export function resolveHost(
  topology: NetworkTopology,
  fromNodeId: string,
  hostOrIp: string,
  useDirectDnsServer?: string
): { ip: string | null; source: 'hosts' | 'dns' | 'ip' | 'failed' } {
  const clean = hostOrIp.trim();
  if (isValidIpv4(clean)) {
    return { ip: clean, source: 'ip' };
  }

  const fromNode = topology.nodes.find((n) => n.id === fromNodeId);
  if (!useDirectDnsServer && fromNode?.hostsFile && fromNode.hostsFile[clean]) {
    return { ip: fromNode.hostsFile[clean], source: 'hosts' };
  }

  if (useDirectDnsServer && useDirectDnsServer !== topology.dnsServerIp) {
    return { ip: null, source: 'failed' };
  }

  const dnsHit = topology.dnsRecords[clean];
  if (dnsHit) {
    return { ip: dnsHit, source: 'dns' };
  }
  return { ip: null, source: 'failed' };
}

function selectLongestRoute(routes: RouteEntry[] | undefined, dstIp: string): RouteEntry | null {
  if (!routes || routes.length === 0) return null;
  let best: RouteEntry | null = null;
  let bestPrefix = -1;
  for (const r of routes) {
    if (cidrContains(r.cidr, dstIp)) {
      const prefix = r.cidr.includes('/') ? Number(r.cidr.split('/')[1]) : 32;
      if (prefix > bestPrefix) {
        bestPrefix = prefix;
        best = r;
      }
    }
  }
  return best;
}

function evaluateFirewall(
  rules: FirewallRule[] | undefined,
  proto: 'ICMP' | 'TCP',
  srcIp: string,
  dstIp: string,
  port?: number
): { allowed: boolean; matchedRule?: FirewallRule } {
  if (!rules || rules.length === 0) return { allowed: true };
  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (rule.proto !== 'ANY' && rule.proto !== proto) continue;
    if (!cidrContains(rule.srcCidr, srcIp)) continue;
    if (!cidrContains(rule.dstCidr, dstIp)) continue;
    if (rule.dstPort !== undefined && rule.proto === 'TCP' && rule.dstPort !== port) continue;
    return { allowed: rule.action === 'ALLOW', matchedRule: rule };
  }
  return { allowed: false };
}

export function tracePacket(
  topology: NetworkTopology,
  fromNodeId: string,
  targetHostOrIp: string,
  proto: 'ICMP' | 'TCP',
  port?: number
): TraceResult {
  const fromNode = topology.nodes.find((n) => n.id === fromNodeId);
  if (!fromNode) {
    return {
      fromNode: fromNodeId,
      targetInput: targetHostOrIp,
      resolvedIp: null,
      dnsSource: 'failed',
      reachable: false,
      connected: false,
      rttMs: 0,
      hops: [],
      summary: `Unknown source node '${fromNodeId}'`,
    };
  }

  const resolved = resolveHost(topology, fromNodeId, targetHostOrIp);
  if (!resolved.ip) {
    return {
      fromNode: fromNodeId,
      targetInput: targetHostOrIp,
      resolvedIp: null,
      dnsSource: 'failed',
      reachable: false,
      connected: false,
      rttMs: 0,
      hops: [
        {
          nodeId: fromNode.id,
          nodeLabel: fromNode.label,
          ip: fromNode.ip,
          action: 'DROP',
          detail: `DNS resolution failed for '${targetHostOrIp}'`,
        },
      ],
      summary: `Could not resolve hostname '${targetHostOrIp}'`,
    };
  }

  const dstIp = resolved.ip;
  const hops: HopStep[] = [];

  // Loopback self-delivery check (e.g. /etc/hosts points vault.helios.internal -> 127.0.0.1)
  if (dstIp === '127.0.0.1' || dstIp === fromNode.ip) {
    if (proto === 'ICMP') {
      hops.push({
        nodeId: fromNode.id,
        nodeLabel: fromNode.label,
        ip: dstIp,
        action: 'DELIVERED',
        detail: `Loopback ICMP reply from ${dstIp} (${resolved.source === 'hosts' ? 'matched /etc/hosts' : 'local'})`,
      });
      return {
        fromNode: fromNodeId,
        targetInput: targetHostOrIp,
        resolvedIp: dstIp,
        dnsSource: resolved.source,
        reachable: dstIp !== '127.0.0.1',
        connected: false,
        rttMs: 0.2,
        hops,
        summary: `Resolved '${targetHostOrIp}' to ${dstIp} via ${resolved.source}`,
      };
    } else {
      const localSvc = fromNode.services?.find((s) => s.port === port);
      hops.push({
        nodeId: fromNode.id,
        nodeLabel: fromNode.label,
        ip: dstIp,
        action: localSvc ? 'DELIVERED' : 'REFUSED',
        detail: localSvc
          ? `Connected to local ${localSvc.name} on ${dstIp}:${port}`
          : `Connection refused on ${dstIp}:${port} (nothing listening locally on ${fromNode.id})`,
      });
      return {
        fromNode: fromNodeId,
        targetInput: targetHostOrIp,
        resolvedIp: dstIp,
        dnsSource: resolved.source,
        reachable: false,
        connected: Boolean(localSvc),
        rttMs: 0.2,
        hops,
        summary: `Connection refused on ${dstIp}:${port}`,
      };
    }
  }

  hops.push({
    nodeId: fromNode.id,
    nodeLabel: fromNode.label,
    ip: fromNode.ip,
    action: 'ORIGIN',
    detail: `Resolved ${targetHostOrIp} -> ${dstIp} (${resolved.source}); crafting ${proto}${port ? `:${port}` : ''} packet`,
  });

  // Check if destination is on same local subnet as fromNode
  const localCidr = `${fromNode.ip}/${fromNode.mask}`;
  const isOnLocalSubnet = cidrContains(localCidr, dstIp);
  const directPeer = topology.nodes.find((n) => n.ip === dstIp);

  if (isOnLocalSubnet) {
    if (!directPeer) {
      hops.push({
        nodeId: fromNode.id,
        nodeLabel: fromNode.label,
        ip: dstIp,
        action: 'DROP',
        detail: `ARP timeout on local subnet ${localCidr}: no host responds at ${dstIp}`,
      });
      return {
        fromNode: fromNodeId,
        targetInput: targetHostOrIp,
        resolvedIp: dstIp,
        dnsSource: resolved.source,
        reachable: false,
        connected: false,
        rttMs: 0,
        hops,
        summary: `Destination Host Unreachable (${dstIp})`,
      };
    }

    if (proto === 'ICMP') {
      hops.push({
        nodeId: directPeer.id,
        nodeLabel: directPeer.label,
        ip: directPeer.ip,
        action: 'DELIVERED',
        detail: `Direct L2 local delivery within /${fromNode.mask}; ICMP Echo Reply received`,
      });
      return {
        fromNode: fromNodeId,
        targetInput: targetHostOrIp,
        resolvedIp: dstIp,
        dnsSource: resolved.source,
        reachable: true,
        connected: true,
        rttMs: 0.8,
        hops,
        summary: `ICMP reachable at ${dstIp} (on-link /${fromNode.mask})`,
      };
    }

    const svc = directPeer.services?.find((s) => s.port === port);
    if (!svc || svc.bindAddress === '127.0.0.1') {
      hops.push({
        nodeId: directPeer.id,
        nodeLabel: directPeer.label,
        ip: directPeer.ip,
        action: 'REFUSED',
        detail: svc
          ? `TCP RST: ${svc.name} is bound to 127.0.0.1:${port}, rejecting remote packet`
          : `TCP RST: no service listening on port ${port}`,
      });
      return {
        fromNode: fromNodeId,
        targetInput: targetHostOrIp,
        resolvedIp: dstIp,
        dnsSource: resolved.source,
        reachable: true,
        connected: false,
        rttMs: 0.9,
        hops,
        summary: `Connection refused on ${dstIp}:${port}`,
      };
    }

    hops.push({
      nodeId: directPeer.id,
      nodeLabel: directPeer.label,
      ip: directPeer.ip,
      action: 'DELIVERED',
      detail: `TCP 3-way handshake complete (SYN -> SYN-ACK -> ACK) with ${svc.name} (${svc.bindAddress}:${port})`,
    });
    return {
      fromNode: fromNodeId,
      targetInput: targetHostOrIp,
      resolvedIp: dstIp,
      dnsSource: resolved.source,
      reachable: true,
      connected: true,
      rttMs: 1.1,
      hops,
      summary: `Connected to ${dstIp}:${port}`,
    };
  }

  // Not on local subnet -> check static routing table
  const route = selectLongestRoute(fromNode.routes, dstIp);
  const nextHopIp = route ? route.via : fromNode.gateway;
  if (!nextHopIp) {
    hops.push({
      nodeId: fromNode.id,
      nodeLabel: fromNode.label,
      ip: fromNode.ip,
      action: 'DROP',
      detail: `No route to host ${dstIp} (outside ${localCidr})`,
    });
    return {
      fromNode: fromNodeId,
      targetInput: targetHostOrIp,
      resolvedIp: dstIp,
      dnsSource: resolved.source,
      reachable: false,
      connected: false,
      rttMs: 0,
      hops,
      summary: `Network is unreachable for ${dstIp}`,
    };
  }

  hops.push({
    nodeId: fromNode.id,
    nodeLabel: fromNode.label,
    ip: fromNode.ip,
    action: 'ROUTE',
    detail: `Outside local /${fromNode.mask} subnet -> matched route ${route?.cidr || 'default'} via ${nextHopIp}`,
  });

  const routerNode = topology.nodes.find((n) => n.ip === nextHopIp);
  if (!routerNode) {
    hops.push({
      nodeId: 'dead-hop',
      nodeLabel: 'Unreachable Next-Hop',
      ip: nextHopIp,
      action: 'DROP',
      detail: `Next-hop gateway ${nextHopIp} did not respond to ARP (dead gateway)`,
    });
    return {
      fromNode: fromNodeId,
      targetInput: targetHostOrIp,
      resolvedIp: dstIp,
      dnsSource: resolved.source,
      reachable: false,
      connected: false,
      rttMs: 0,
      hops,
      summary: `Packet dropped at dead next-hop ${nextHopIp}`,
    };
  }

  // If packet went to router for a host actually on the router's LAN subnet (10.42.1.x hairpin due to /26 mask)
  if (directPeer && cidrContains(`${routerNode.ip}/${routerNode.mask}`, dstIp)) {
    hops.push({
      nodeId: routerNode.id,
      nodeLabel: routerNode.label,
      ip: routerNode.ip,
      action: 'DROP',
      detail: `Router ${routerNode.id} dropped hairpin LAN packet to ${dstIp}: source mask /${fromNode.mask} is narrower than LAN /${routerNode.mask}`,
    });
    return {
      fromNode: fromNodeId,
      targetInput: targetHostOrIp,
      resolvedIp: dstIp,
      dnsSource: resolved.source,
      reachable: false,
      connected: false,
      rttMs: 0,
      hops,
      summary: `Dropped by ${routerNode.id}: subnet mask mismatch on ${fromNode.id} (/${fromNode.mask})`,
    };
  }

  // Evaluate router firewall rules
  const fw = evaluateFirewall(routerNode.firewall, proto, fromNode.ip, dstIp, port);
  if (!fw.allowed) {
    hops.push({
      nodeId: routerNode.id,
      nodeLabel: routerNode.label,
      ip: routerNode.ip,
      action: 'DROP',
      detail: fw.matchedRule
        ? `Firewall rule ${fw.matchedRule.id} (${fw.matchedRule.action} ${fw.matchedRule.proto} ${fw.matchedRule.srcCidr} -> ${fw.matchedRule.dstCidr}${fw.matchedRule.dstPort ? ':' + fw.matchedRule.dstPort : ''}) dropped packet`
        : `Firewall default policy dropped ${proto} packet`,
    });
    return {
      fromNode: fromNodeId,
      targetInput: targetHostOrIp,
      resolvedIp: dstIp,
      dnsSource: resolved.source,
      reachable: false,
      connected: false,
      rttMs: 0,
      hops,
      summary: `Packet blocked by ${routerNode.id} firewall (${fw.matchedRule?.id || 'default'})`,
    };
  }

  hops.push({
    nodeId: routerNode.id,
    nodeLabel: routerNode.label,
    ip: routerNode.ip,
    action: 'PASS',
    detail: `Forwarded by ${routerNode.id} (matched rule ${fw.matchedRule?.id || 'allow'})`,
  });

  if (!directPeer) {
    hops.push({
      nodeId: 'unknown',
      nodeLabel: 'Unknown Host',
      ip: dstIp,
      action: 'DROP',
      detail: `No host active at ${dstIp}`,
    });
    return {
      fromNode: fromNodeId,
      targetInput: targetHostOrIp,
      resolvedIp: dstIp,
      dnsSource: resolved.source,
      reachable: false,
      connected: false,
      rttMs: 0,
      hops,
      summary: `Destination host ${dstIp} not found`,
    };
  }

  if (proto === 'ICMP') {
    hops.push({
      nodeId: directPeer.id,
      nodeLabel: directPeer.label,
      ip: directPeer.ip,
      action: 'DELIVERED',
      detail: `ICMP Echo Reply received from ${directPeer.ip}`,
    });
    return {
      fromNode: fromNodeId,
      targetInput: targetHostOrIp,
      resolvedIp: dstIp,
      dnsSource: resolved.source,
      reachable: true,
      connected: true,
      rttMs: 2.4,
      hops,
      summary: `ICMP reachable at ${dstIp} (2 hops)`,
    };
  }

  // TCP port check on destination node
  const svc = directPeer.services?.find((s) => s.port === port);
  if (!svc) {
    hops.push({
      nodeId: directPeer.id,
      nodeLabel: directPeer.label,
      ip: directPeer.ip,
      action: 'REFUSED',
      detail: `TCP RST: no service bound to port ${port} on ${directPeer.id}`,
    });
    return {
      fromNode: fromNodeId,
      targetInput: targetHostOrIp,
      resolvedIp: dstIp,
      dnsSource: resolved.source,
      reachable: true,
      connected: false,
      rttMs: 2.6,
      hops,
      summary: `Connection refused: no listener on ${dstIp}:${port}`,
    };
  }

  if (svc.bindAddress === '127.0.0.1') {
    hops.push({
      nodeId: directPeer.id,
      nodeLabel: directPeer.label,
      ip: directPeer.ip,
      action: 'REFUSED',
      detail: `TCP RST: ${svc.name} is bound to loopback 127.0.0.1:${port} only, refusing remote interface traffic`,
    });
    return {
      fromNode: fromNodeId,
      targetInput: targetHostOrIp,
      resolvedIp: dstIp,
      dnsSource: resolved.source,
      reachable: true,
      connected: false,
      rttMs: 2.5,
      hops,
      summary: `Connection refused: ${svc.name} bound to 127.0.0.1:${port} (loopback only)`,
    };
  }

  hops.push({
    nodeId: directPeer.id,
    nodeLabel: directPeer.label,
    ip: directPeer.ip,
    action: 'DELIVERED',
    detail: `TCP 3-way handshake complete (SYN -> SYN-ACK -> ACK) on ${svc.name} (${svc.bindAddress}:${port})`,
  });

  return {
    fromNode: fromNodeId,
    targetInput: targetHostOrIp,
    resolvedIp: dstIp,
    dnsSource: resolved.source,
    reachable: true,
    connected: true,
    rttMs: 2.8,
    hops,
    summary: `TCP port ${port} open on ${dstIp} (${svc.name})`,
  };
}

export function simulateHttpRequest(
  topology: NetworkTopology,
  fromNodeId: string,
  rawUrl: string,
  headers: Record<string, string>
): HttpResponse {
  const match = rawUrl.trim().match(/^https?:\/\/([^/:]+)(?::(\d+))?(\/.*)?$/i);
  if (!match) {
    return {
      ok: false,
      status: 0,
      statusText: 'Bad URL',
      headers: {},
      body: '',
      error: `curl: (3) URL rejected or malformed: '${rawUrl}'`,
    };
  }

  const host = match[1];
  const port = match[2] ? Number(match[2]) : 80;
  const path = match[3] || '/';

  const trace = tracePacket(topology, fromNodeId, host, 'TCP', port);
  if (!trace.resolvedIp) {
    return {
      ok: false,
      status: 0,
      statusText: 'DNS Error',
      headers: {},
      body: '',
      error: `curl: (6) Could not resolve host: ${host}`,
    };
  }
  if (!trace.reachable) {
    return {
      ok: false,
      status: 0,
      statusText: 'Timeout',
      headers: {},
      body: '',
      error: `curl: (28) Connection timed out to ${host} (${trace.resolvedIp}) port ${port} — ${trace.summary}`,
    };
  }
  if (!trace.connected) {
    return {
      ok: false,
      status: 0,
      statusText: 'Connection Refused',
      headers: {},
      body: '',
      error: `curl: (7) Failed to connect to ${host} (${trace.resolvedIp}) port ${port}: Connection refused (${trace.summary})`,
    };
  }

  const endpoint: HttpEndpoint | undefined = topology.httpEndpoints.find(
    (e) => e.host === trace.resolvedIp && e.port === port && e.path === path
  );
  if (!endpoint) {
    return {
      ok: false,
      status: 404,
      statusText: 'Not Found',
      headers: { 'Content-Type': 'text/plain', 'Server': 'helios-vault/2.4' },
      body: `404 Not Found: ${path}`,
    };
  }

  if (endpoint.requiredToken) {
    const authHeader =
      headers['authorization'] ||
      headers['Authorization'] ||
      '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      return {
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        headers: {
          'Content-Type': 'application/json',
          'WWW-Authenticate': 'Bearer realm="helios-vault"',
          'Server': 'helios-vault/2.4',
        },
        body: JSON.stringify({
          error: 'unauthorized',
          message: 'Missing Authorization: Bearer <jwt> header',
        }),
      };
    }
    if (token !== endpoint.requiredToken) {
      return {
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        headers: {
          'Content-Type': 'application/json',
          'WWW-Authenticate': 'Bearer realm="helios-vault", error="invalid_token"',
          'Server': 'helios-vault/2.4',
        },
        body: JSON.stringify({
          error: 'invalid_or_expired_token',
          message: 'Token expired or insufficient role (admin role required)',
        }),
      };
    }
  }

  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Server': 'helios-vault/2.4',
      'X-Helios-Audit': 'sealed',
    },
    body: endpoint.responseBody,
  };
}
