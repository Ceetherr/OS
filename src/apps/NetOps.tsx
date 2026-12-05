import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  KeyRound,
  Network,
  Play,
  Plus,
  Radio,
  Send,
  Trash2,
} from 'lucide-react';
import { playAlertThud, playUiBlip, playVerifiedChime } from '../engine/audio';
import {
  getCidrInfo,
  resolveHost,
  simulateHttpRequest,
  tracePacket,
  type HttpResponse,
  type TraceResult,
} from '../engine/network/simulator';
import { useTraceOS } from '../engine/store';
import { base64ToBytes, bytesToUtf8 } from '../engine/vfs';
import type { PcapPacket } from '../types/campaign';

interface NodePos {
  x: number;
  y: number;
}

const TOPO_COORDS: Record<string, NodePos> = {
  ws: { x: 112, y: 148 },
  relay: { x: 112, y: 42 },
  'gw-1': { x: 370, y: 148 },
  vault: { x: 628, y: 148 },
  'gw-edge': { x: 370, y: 114 },
  'edge-cache': { x: 628, y: 44 },
  'rogue-c2': { x: 628, y: 150 },
};

const EXPIRED_SAMPLE_JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJlZGdlX2d1ZXN0Iiwicm9sZSI6InJlYWRvbmx5IiwiZXhwIjoxNzAwMDAwMDAwfQ.dead_sig_0001';

const CASE_VALID_JWT: Record<string, { puzzleId: string; jwt: string; defaultUrl: string }> = {
  'campaign-01': {
    puzzleId: '3.4',
    jwt: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJzdmNfYXVkaXQiLCJyb2xlIjoiYWRtaW4iLCJleHAiOjE4OTM0NTYwMDB9.helios_valid_sig_9941',
    defaultUrl: 'http://vault.helios.internal:8443/final_trace.log',
  },
  'campaign-02': {
    puzzleId: 'c2.4',
    jwt: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJzdmNfY2FjaGVfb3BzIiwicm9sZSI6ImFkbWluIiwiZXhwIjoxODkzNDU2MDAwfQ.helios_c2_seal_4410',
    defaultUrl: 'http://cache-health.helios.internal:8080/seal',
  },
};

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const clean = segment.trim().replace(/-/g, '+').replace(/_/g, '/');
    const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
    const text = bytesToUtf8(base64ToBytes(clean + pad));
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function NetOps({ initialTab }: { initialTab?: string }) {
  const { campaign, solvedIds, network, updateNetwork, openApp, pushToast } = useTraceOS();
  const [activeTab, setActiveTab] = useState<'topology' | 'pcap' | 'jwt'>(
    initialTab === 'pcap' || initialTab === 'jwt' ? initialTab : 'topology'
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string>('ws');
  const [diagCmd, setDiagCmd] = useState<'ping' | 'dig' | 'traceroute' | 'probe'>('ping');
  const [diagTarget, setDiagTarget] = useState<string>(
    campaign.campaignId === 'campaign-02' ? '198.51.100.77' : 'vault.helios.internal'
  );
  const [diagPort, setDiagPort] = useState<string>(
    campaign.campaignId === 'campaign-02' ? '6389' : '8443'
  );
  const [lastTrace, setLastTrace] = useState<TraceResult | null>(null);
  const [diagOutput, setDiagOutput] = useState<string>('');
  const [newHostName, setNewHostName] = useState('');
  const [newHostIp, setNewHostIp] = useState('');

  // PCAP state
  const [pcapFilter, setPcapFilter] = useState<'all' | 'suspicious' | 'TCP' | 'DNS' | 'HTTP_TLS'>('all');
  const [pcapSearch, setPcapSearch] = useState('');
  const [selectedPacketId, setSelectedPacketId] = useState<number | null>(null);

  // HTTP / JWT Inspector state
  const caseDefaults = CASE_VALID_JWT[campaign.campaignId] || CASE_VALID_JWT['campaign-01'];
  const [httpUrl, setHttpUrl] = useState<string>(caseDefaults.defaultUrl);
  const [jwtInput, setJwtInput] = useState<string>(EXPIRED_SAMPLE_JWT);
  const [httpResponse, setHttpResponse] = useState<HttpResponse | null>(null);

  useEffect(() => {
    if (initialTab === 'pcap' || initialTab === 'jwt' || initialTab === 'topology') {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    setSelectedNodeId('ws');
    setLastTrace(null);
    setDiagOutput('');
    setSelectedPacketId(null);
    setHttpResponse(null);
    if (campaign.campaignId === 'campaign-02') {
      setDiagTarget('198.51.100.77');
      setDiagPort('6389');
      setHttpUrl('http://cache-health.helios.internal:8080/seal');
    } else {
      setDiagTarget('vault.helios.internal');
      setDiagPort('8443');
      setHttpUrl('http://vault.helios.internal:8443/final_trace.log');
    }
  }, [campaign.campaignId]);

  const selectedNode = useMemo(
    () => network.nodes.find((n) => n.id === selectedNodeId) || network.nodes[0],
    [network.nodes, selectedNodeId]
  );

  const cidrInfo = useMemo(
    () => getCidrInfo(selectedNode.ip, selectedNode.mask),
    [selectedNode.ip, selectedNode.mask]
  );

  const filteredPackets = useMemo(() => {
    const packets = network.pcapPackets || [];
    const q = pcapSearch.trim().toLowerCase();
    return packets.filter((pkt) => {
      if (pcapFilter === 'suspicious' && !pkt.suspicious) return false;
      if (pcapFilter === 'TCP' && pkt.proto !== 'TCP') return false;
      if (pcapFilter === 'DNS' && pkt.proto !== 'DNS') return false;
      if (pcapFilter === 'HTTP_TLS' && pkt.proto !== 'HTTP' && pkt.proto !== 'TLS') return false;
      if (!q) return true;
      return (
        pkt.srcIp.toLowerCase().includes(q) ||
        pkt.dstIp.toLowerCase().includes(q) ||
        pkt.info.toLowerCase().includes(q) ||
        pkt.payloadPreview.toLowerCase().includes(q) ||
        String(pkt.dstPort || '').includes(q)
      );
    });
  }, [network.pcapPackets, pcapFilter, pcapSearch]);

  const selectedPacket: PcapPacket | null = useMemo(() => {
    if (filteredPackets.length === 0) return null;
    return filteredPackets.find((p) => p.id === selectedPacketId) || filteredPackets[0];
  }, [filteredPackets, selectedPacketId]);

  const parsedJwt = useMemo(() => {
    const clean = jwtInput.replace(/^Bearer\s+/i, '').trim();
    const parts = clean.split('.');
    if (parts.length !== 3) return null;
    const header = decodeBase64UrlJson(parts[0]);
    const payload = decodeBase64UrlJson(parts[1]);
    const signature = parts[2];
    const exp = typeof payload?.exp === 'number' ? payload.exp : null;
    const nowEpoch = Math.floor(Date.now() / 1000);
    const isExpired = exp !== null ? exp < nowEpoch : false;
    return {
      raw: clean,
      parts,
      header,
      payload,
      signature,
      exp,
      expIso: exp !== null ? new Date(exp * 1000).toISOString() : null,
      isExpired,
    };
  }, [jwtInput]);

  const runDiagnostic = (e?: React.FormEvent) => {
    e?.preventDefault();
    const target = diagTarget.trim();
    if (!target) return;

    if (diagCmd === 'dig') {
      const dns = resolveHost(network, 'ws', target, network.dnsServerIp);
      setLastTrace(null);
      if (dns.ip) {
        playUiBlip();
        setDiagOutput(`DNS Query @${network.dnsServerIp}: ${target} IN A ${dns.ip}`);
      } else {
        playAlertThud();
        setDiagOutput(`DNS Query @${network.dnsServerIp}: NXDOMAIN (${target} not found)`);
      }
      return;
    }

    const proto = diagCmd === 'probe' ? 'TCP' : 'ICMP';
    const port = diagCmd === 'probe' ? Number(diagPort) || 8443 : undefined;
    const res = tracePacket(network, 'ws', target, proto, port);
    setLastTrace(res);
    setDiagOutput(res.summary);
    if (res.connected) playVerifiedChime();
    else if (res.reachable) playUiBlip();
    else playAlertThud();
  };

  const handleRunHttpTest = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanToken = jwtInput.replace(/^Bearer\s+/i, '').trim();
    const resp = simulateHttpRequest(
      network,
      'ws',
      httpUrl,
      cleanToken ? { Authorization: `Bearer ${cleanToken}` } : {}
    );
    setHttpResponse(resp);
    if (resp.ok) playVerifiedChime();
    else playAlertThud();
  };

  const handleMaskChange = (nextMask: number) => {
    updateNetwork((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === selectedNode.id ? { ...n, mask: nextMask } : n)),
    }));
  };

  const handleRemoveHost = (hostKey: string) => {
    updateNetwork((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => {
        if (n.id !== selectedNode.id || !n.hostsFile) return n;
        const copy = { ...n.hostsFile };
        delete copy[hostKey];
        return { ...n, hostsFile: copy };
      }),
    }));
  };

  const handleAddHost = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHostName.trim() || !newHostIp.trim()) return;
    updateNetwork((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => {
        if (n.id !== selectedNode.id) return n;
        return {
          ...n,
          hostsFile: { ...(n.hostsFile || {}), [newHostName.trim()]: newHostIp.trim() },
        };
      }),
    }));
    setNewHostName('');
    setNewHostIp('');
  };

  const handleUpdateRouteVia = (idx: number, nextVia: string) => {
    updateNetwork((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => {
        if (n.id !== selectedNode.id || !n.routes) return n;
        const routes = n.routes.map((r, rIdx) => (rIdx === idx ? { ...r, via: nextVia } : r));
        return { ...n, routes };
      }),
    }));
  };

  const handleMoveFirewallRule = (idx: number, dir: -1 | 1) => {
    updateNetwork((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => {
        if (n.id !== selectedNode.id || !n.firewall) return n;
        const target = idx + dir;
        if (target < 0 || target >= n.firewall.length) return n;
        const copy = [...n.firewall];
        const [item] = copy.splice(idx, 1);
        copy.splice(target, 0, item);
        return { ...n, firewall: copy };
      }),
    }));
  };

  const handleToggleFirewallRule = (idx: number) => {
    updateNetwork((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => {
        if (n.id !== selectedNode.id || !n.firewall) return n;
        return {
          ...n,
          firewall: n.firewall.map((r, rIdx) => (rIdx === idx ? { ...r, enabled: !r.enabled } : r)),
        };
      }),
    }));
  };

  const handleToggleBindAddress = (port: number) => {
    updateNetwork((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => {
        if (n.id !== selectedNode.id || !n.services) return n;
        return {
          ...n,
          services: n.services.map((s) =>
            s.port === port
              ? { ...s, bindAddress: s.bindAddress === '127.0.0.1' ? '0.0.0.0' : '127.0.0.1' }
              : s
          ),
        };
      }),
    }));
    pushToast({
      title: 'Service Binding Updated',
      detail: `Updated listener bind address on ${selectedNode.id}:${port}`,
      tone: 'info',
    });
  };

  const getEdgeVisual = (from: string, to: string): { color: string; active: boolean } => {
    if (!lastTrace || lastTrace.hops.length === 0) {
      return { color: 'var(--t-code-border)', active: false };
    }
    const hopIds = lastTrace.hops.map((h) => h.nodeId);
    const idxFrom = hopIds.indexOf(from);
    const idxTo = hopIds.indexOf(to);
    if (idxFrom !== -1 && idxTo !== -1) {
      const targetHop = lastTrace.hops[idxTo];
      if (targetHop.action === 'DROP') return { color: 'var(--t-code-error)', active: true };
      if (targetHop.action === 'REFUSED') return { color: 'var(--t-code-text)', active: true };
      return { color: 'var(--t-code-success)', active: true };
    }
    if (idxFrom !== -1 && hopIds.includes('dead-hop') && (to === 'gw-1' || to === 'gw-edge')) {
      return { color: 'var(--t-code-error)', active: true };
    }
    return { color: 'var(--t-code-border)', active: false };
  };

  const canLoadCampaignJwt = solvedIds.includes(caseDefaults.puzzleId);

  return (
    <div
      className="flex flex-col h-full"
      style={{ backgroundColor: 'var(--t-surface)', color: 'var(--t-text)' }}
    >
      {/* Top Diagnostic Runner & Sub-Nav Tabs */}
      <div
        className="shrink-0 p-2 border-b-2 flex flex-wrap items-center justify-between gap-2"
        style={{
          backgroundColor: 'var(--t-surface-2)',
          borderColor: 'var(--t-border)',
        }}
      >
        <div
          className="flex items-center gap-1 p-1 t-bevel-inset"
          style={{ backgroundColor: 'var(--t-surface-3)' }}
        >
          <button
            type="button"
            onClick={() => setActiveTab('topology')}
            className={`px-2.5 py-1 t-text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              activeTab === 'topology' ? 't-btn-primary' : 't-btn'
            }`}
          >
            <Network className="w-3.5 h-3.5 shrink-0" />
            <span>Topology</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('pcap')}
            className={`px-2.5 py-1 t-text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              activeTab === 'pcap' ? 't-btn-primary' : 't-btn'
            }`}
          >
            <Radio className="w-3.5 h-3.5 shrink-0" />
            <span>Packet Capture ({(network.pcapPackets || []).length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('jwt')}
            className={`px-2.5 py-1 t-text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              activeTab === 'jwt' ? 't-btn-primary' : 't-btn'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 shrink-0" />
            <span>HTTP &amp; JWT Lab</span>
          </button>
        </div>

        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          {activeTab === 'topology' && (
            <form onSubmit={runDiagnostic} className="flex items-center gap-1.5 flex-wrap">
              <select
                value={diagCmd}
                onChange={(e) => setDiagCmd(e.target.value as typeof diagCmd)}
                aria-label="Diagnostic tool"
                className="t-input px-2 py-1 t-text-mono font-bold"
              >
                <option value="ping">ping (ICMP)</option>
                <option value="dig">dig @{network.dnsServerIp}</option>
                <option value="traceroute">traceroute</option>
                <option value="probe">probe (TCP)</option>
              </select>

              <input
                type="text"
                value={diagTarget}
                onChange={(e) => setDiagTarget(e.target.value)}
                placeholder="Host or IP"
                aria-label="Target host or IP"
                className="w-44 t-input px-2 py-1 t-text-mono"
              />

              {diagCmd === 'probe' && (
                <input
                  type="text"
                  value={diagPort}
                  onChange={(e) => setDiagPort(e.target.value)}
                  placeholder="8443"
                  aria-label="TCP port"
                  className="w-16 t-input px-2 py-1 t-text-mono font-bold"
                />
              )}

              <button
                type="submit"
                className="px-2.5 py-1 t-btn-primary t-text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5 shrink-0" />
                <span>Run Trace</span>
              </button>
            </form>
          )}

          <button
            type="button"
            onClick={() => openApp('manual', { manualPageId: 'net-ref' })}
            className="px-2.5 py-1 t-btn t-text-xs font-bold whitespace-nowrap shrink-0"
          >
            NetOps Docs
          </button>
        </div>
      </div>

      {/* Main Split: Left Workspace Tab | Selected Node Config */}
      <div className="flex-1 min-h-0 flex">
        {activeTab === 'topology' && (
          <div className="flex-1 min-w-0 flex flex-col overflow-y-auto p-3.5 gap-3.5">
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <h3 className="t-text-xs font-bold">
                  Network Topology (Click any node to configure)
                </h3>
                <span className="t-text-mono font-bold" style={{ color: 'var(--t-text-muted)' }}>
                  DNS: {network.dnsServerIp}
                </span>
              </div>

              {/* Dynamic SVG Link Graph */}
              <div
                className="border-2 p-2.5 mb-2.5"
                style={{
                  backgroundColor: 'var(--t-code-bg)',
                  borderColor: 'var(--t-code-border)',
                }}
              >
                <svg viewBox="0 0 740 200" className="w-full h-48 select-none">
                  {network.links.map(([fromId, toId]) => {
                    const p1 = TOPO_COORDS[fromId] || { x: 112, y: 100 };
                    const p2 = TOPO_COORDS[toId] || { x: 370, y: 100 };
                    const vis = getEdgeVisual(fromId, toId);
                    const midX = (p1.x + p2.x) / 2;
                    const midY = (p1.y + p2.y) / 2;
                    const labelOffset = p1.x === p2.x ? 64 : 0;
                    return (
                      <g key={`${fromId}-${toId}`}>
                        <line
                          x1={p1.x}
                          y1={p1.y}
                          x2={p2.x}
                          y2={p2.y}
                          stroke={vis.color}
                          strokeWidth={vis.active ? 2.5 : 1.5}
                          className={vis.active ? 'trace-link-active' : ''}
                        />
                        <text
                          x={midX + labelOffset}
                          y={midY - 8}
                          textAnchor="middle"
                          fill="var(--t-code-muted)"
                          fontSize="16"
                          fontFamily="var(--t-font-mono)"
                        >
                          {fromId} ↔ {toId}
                        </text>
                      </g>
                    );
                  })}

                  {network.nodes.map((node, idx) => {
                    const pos = TOPO_COORDS[node.id] || { x: 112 + idx * 170, y: 100 };
                    const isSelected = node.id === selectedNode.id;
                    const hop = lastTrace?.hops.find((h) => h.nodeId === node.id);
                    const stroke = hop
                      ? hop.action === 'DELIVERED' || hop.action === 'PASS'
                        ? 'var(--t-code-success)'
                        : hop.action === 'DROP' || hop.action === 'REFUSED'
                        ? 'var(--t-code-error)'
                        : 'var(--t-code-text)'
                      : isSelected
                      ? 'var(--t-code-text)'
                      : 'var(--t-code-border)';

                    return (
                      <g
                        key={node.id}
                        onClick={() => setSelectedNodeId(node.id)}
                        className="cursor-pointer"
                      >
                        <rect
                          x={pos.x - 98}
                          y={pos.y - 28}
                          width={196}
                          height={56}
                          fill={isSelected ? 'var(--t-term-select-bg)' : 'var(--t-code-surface)'}
                          stroke={stroke}
                          strokeWidth={isSelected ? 2.5 : 1.5}
                        />
                        <text
                          x={pos.x}
                          y={pos.y - 4}
                          textAnchor="middle"
                          fill="var(--t-code-body)"
                          fontSize="17"
                          fontWeight="700"
                          fontFamily="var(--t-font-sans)"
                        >
                          {node.id} ({node.role === 'router' ? 'FW' : node.role === 'workstation' ? 'WS' : 'SRV'})
                        </text>
                        <text
                          x={pos.x}
                          y={pos.y + 18}
                          textAnchor="middle"
                          fill={isSelected ? 'var(--t-code-text)' : 'var(--t-code-info)'}
                          fontSize="16"
                          fontFamily="var(--t-font-mono)"
                        >
                          {node.ip}/{node.mask}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>

              <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2">
                {network.nodes.map((node) => {
                  const isSelected = node.id === selectedNode.id;
                  const hopMatch = lastTrace?.hops.find((h) => h.nodeId === node.id);
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => setSelectedNodeId(node.id)}
                      className="text-left p-2.5 border-2 transition-colors"
                      style={{
                        backgroundColor: isSelected
                          ? 'var(--t-title-active-bg)'
                          : 'var(--t-surface-inset)',
                        borderColor: isSelected ? 'var(--t-border-active)' : 'var(--t-border)',
                        color: isSelected ? 'var(--t-title-active-text)' : 'var(--t-text)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="t-text-xs font-bold truncate">{node.label}</span>
                        {hopMatch && (
                          <span
                            className="t-text-xs font-bold shrink-0 px-1.5 py-0.5"
                            style={{
                              backgroundColor: isSelected
                                ? 'var(--t-accent)'
                                : hopMatch.action === 'DELIVERED' || hopMatch.action === 'PASS'
                                ? 'var(--t-success-bg)'
                                : hopMatch.action === 'DROP' || hopMatch.action === 'REFUSED'
                                ? 'var(--t-alert-bg)'
                                : 'var(--t-warning-bg)',
                              color: isSelected
                                ? 'var(--t-accent-ink)'
                                : hopMatch.action === 'DELIVERED' || hopMatch.action === 'PASS'
                                ? 'var(--t-success)'
                                : hopMatch.action === 'DROP' || hopMatch.action === 'REFUSED'
                                ? 'var(--t-alert)'
                                : 'var(--t-warning)',
                            }}
                          >
                            {hopMatch.action}
                          </span>
                        )}
                      </div>
                      <div
                        className="t-text-mono font-bold mt-0.5"
                        style={{
                          color: isSelected ? 'var(--t-accent)' : 'var(--t-accent-text)',
                        }}
                      >
                        {node.ip}/{node.mask}
                      </div>
                      {node.services && node.services.length > 0 && (
                        <div
                          className="mt-1 t-text-mono truncate"
                          style={{
                            color: isSelected
                              ? 'var(--t-title-active-text)'
                              : 'var(--t-text-muted)',
                          }}
                        >
                          {node.services
                            .map((s) => `${s.name} ${s.bindAddress}:${s.port}`)
                            .join(' · ')}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              className="flex-1 min-h-[150px] border-2 p-3 flex flex-col"
              style={{
                backgroundColor: 'var(--t-surface-inset)',
                borderColor: 'var(--t-border)',
              }}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <h3 className="t-text-xs font-bold">
                  Packet Hop Trace &amp; Diagnostic Output
                </h3>
                {lastTrace && (
                  <span
                    className="t-text-xs font-bold px-2 py-0.5"
                    style={{
                      backgroundColor: lastTrace.connected
                        ? 'var(--t-success-bg)'
                        : lastTrace.reachable
                        ? 'var(--t-warning-bg)'
                        : 'var(--t-alert-bg)',
                      color: lastTrace.connected
                        ? 'var(--t-success)'
                        : lastTrace.reachable
                        ? 'var(--t-warning)'
                        : 'var(--t-alert)',
                    }}
                  >
                    {lastTrace.connected
                      ? 'CONNECTED'
                      : lastTrace.reachable
                      ? 'HOST REACHED · PORT REFUSED'
                      : 'BLOCKED / UNREACHABLE'}
                  </span>
                )}
              </div>

              {diagOutput ? (
                <div className="space-y-2">
                  <div
                    className="p-2.5 border t-text-mono"
                    style={{
                      backgroundColor: 'var(--t-code-bg)',
                      borderColor: 'var(--t-code-border)',
                      color: 'var(--t-code-body)',
                    }}
                  >
                    {diagOutput}
                  </div>
                  {lastTrace && (
                    <div className="space-y-1.5">
                      {lastTrace.hops.map((hop, idx) => (
                        <div
                          key={idx}
                          className="p-2.5 border-2 t-text-xs flex items-start justify-between gap-3"
                          style={{
                            backgroundColor: 'var(--t-surface-2)',
                            borderColor: 'var(--t-border-subtle)',
                          }}
                        >
                          <div className="min-w-0">
                            <span className="font-bold mr-1.5" style={{ color: 'var(--t-text-muted)' }}>
                              Hop {idx + 1}:
                            </span>
                            <span className="font-bold" style={{ color: 'var(--t-accent-text)' }}>
                              {hop.nodeLabel}
                            </span>
                            <span className="t-text-mono ml-1.5" style={{ color: 'var(--t-text-muted)' }}>
                              ({hop.ip})
                            </span>
                            <div className="mt-0.5" style={{ color: 'var(--t-text)' }}>
                              {hop.detail}
                            </div>
                          </div>
                          <span
                            className="t-text-xs font-bold shrink-0 px-1.5 py-0.5"
                            style={{
                              backgroundColor:
                                hop.action === 'DELIVERED' || hop.action === 'PASS'
                                  ? 'var(--t-success-bg)'
                                  : hop.action === 'DROP' || hop.action === 'REFUSED'
                                  ? 'var(--t-alert-bg)'
                                  : 'var(--t-warning-bg)',
                              color:
                                hop.action === 'DELIVERED' || hop.action === 'PASS'
                                  ? 'var(--t-success)'
                                  : hop.action === 'DROP' || hop.action === 'REFUSED'
                                  ? 'var(--t-alert)'
                                  : 'var(--t-warning)',
                            }}
                          >
                            {hop.action}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div
                  className="t-text-sm my-auto text-center"
                  style={{ color: 'var(--t-text-muted)' }}
                >
                  Select a diagnostic command above (ping, dig, traceroute, probe) and click Run Trace.
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'pcap' && (
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden p-3.5 gap-3">
            {/* PCAP Filter Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div
                className="flex items-center gap-1 p-1 t-bevel-inset flex-wrap"
                style={{ backgroundColor: 'var(--t-surface-3)' }}
              >
                {(
                  [
                    ['all', 'All Frames'],
                    ['suspicious', 'Flagged'],
                    ['TCP', 'TCP'],
                    ['DNS', 'DNS'],
                    ['HTTP_TLS', 'HTTP/TLS'],
                  ] as const
                ).map(([fId, label]) => (
                  <button
                    key={fId}
                    type="button"
                    onClick={() => setPcapFilter(fId)}
                    className={`px-2.5 py-1 t-text-xs font-bold whitespace-nowrap ${
                      pcapFilter === fId ? 't-btn-primary' : 't-btn'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={pcapSearch}
                onChange={(e) => setPcapSearch(e.target.value)}
                placeholder="Filter IP, port, or payload..."
                aria-label="Filter PCAP packets"
                className="w-60 t-input px-2.5 py-1 t-text-mono"
              />
            </div>

            {/* Packet Table */}
            <div
              className="flex-1 min-h-0 border-2 overflow-auto"
              style={{
                backgroundColor: 'var(--t-code-bg)',
                borderColor: 'var(--t-border)',
              }}
            >
              <table className="w-full text-left border-collapse t-text-mono">
                <thead
                  className="border-b-2 sticky top-0"
                  style={{
                    backgroundColor: 'var(--t-term-surface-2)',
                    borderColor: 'var(--t-code-border)',
                    color: 'var(--t-code-body)',
                  }}
                >
                  <tr>
                    <th className="px-2.5 py-1.5 font-bold">#</th>
                    <th className="px-2.5 py-1.5 font-bold">Time</th>
                    <th className="px-2.5 py-1.5 font-bold">Source</th>
                    <th className="px-2.5 py-1.5 font-bold">Destination</th>
                    <th className="px-2.5 py-1.5 font-bold">Proto</th>
                    <th className="px-2.5 py-1.5 font-bold">Info</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPackets.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-8 text-center"
                        style={{ color: 'var(--t-code-muted)' }}
                      >
                        No captured frames match this filter.
                      </td>
                    </tr>
                  ) : (
                    filteredPackets.map((pkt) => {
                      const selected = selectedPacket?.id === pkt.id;
                      return (
                        <tr
                          key={pkt.id}
                          onClick={() => setSelectedPacketId(pkt.id)}
                          className="cursor-pointer border-b transition-colors"
                          style={{
                            borderColor: 'var(--t-code-border)',
                            backgroundColor: selected
                              ? 'var(--t-term-select-bg)'
                              : pkt.suspicious
                              ? 'rgba(155, 35, 53, 0.28)'
                              : 'transparent',
                          }}
                        >
                          <td className="px-2.5 py-1" style={{ color: 'var(--t-code-muted)' }}>
                            {pkt.id}
                          </td>
                          <td
                            className="px-2.5 py-1 whitespace-nowrap"
                            style={{ color: 'var(--t-code-body)' }}
                          >
                            {pkt.timestamp}
                          </td>
                          <td
                            className="px-2.5 py-1 whitespace-nowrap"
                            style={{ color: 'var(--t-code-info)' }}
                          >
                            {pkt.srcIp}
                            {pkt.srcPort ? `:${pkt.srcPort}` : ''}
                          </td>
                          <td
                            className="px-2.5 py-1 whitespace-nowrap"
                            style={{ color: 'var(--t-code-text)' }}
                          >
                            {pkt.dstIp}
                            {pkt.dstPort ? `:${pkt.dstPort}` : ''}
                          </td>
                          <td
                            className="px-2.5 py-1 whitespace-nowrap"
                            style={{ color: 'var(--t-code-body)' }}
                          >
                            {pkt.proto}
                          </td>
                          <td
                            className="px-2.5 py-1"
                            style={{
                              color: pkt.suspicious ? 'var(--t-code-error)' : 'var(--t-code-body)',
                            }}
                          >
                            {pkt.info}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Frame Payload Inspector */}
            {selectedPacket && (
              <div
                className="shrink-0 p-3 border-2 space-y-2"
                style={{
                  backgroundColor: 'var(--t-surface-inset)',
                  borderColor: 'var(--t-border)',
                }}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="t-text-mono font-bold">
                    Frame #{selectedPacket.id} · {selectedPacket.proto} ({selectedPacket.length} bytes)
                    {selectedPacket.flags ? ` · [${selectedPacket.flags}]` : ''}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDiagCmd(selectedPacket.dstPort ? 'probe' : 'ping');
                      setDiagTarget(selectedPacket.dstIp);
                      if (selectedPacket.dstPort) setDiagPort(String(selectedPacket.dstPort));
                      setActiveTab('topology');
                      const res = tracePacket(
                        network,
                        'ws',
                        selectedPacket.dstIp,
                        selectedPacket.dstPort ? 'TCP' : 'ICMP',
                        selectedPacket.dstPort
                      );
                      setLastTrace(res);
                      setDiagOutput(res.summary);
                    }}
                    className="px-2.5 py-1 t-btn-primary t-text-xs font-bold whitespace-nowrap shrink-0"
                  >
                    Live Probe {selectedPacket.dstIp}
                    {selectedPacket.dstPort ? `:${selectedPacket.dstPort}` : ''}
                  </button>
                </div>
                <pre
                  className="p-2.5 border t-text-mono overflow-x-auto whitespace-pre-wrap break-all"
                  style={{
                    backgroundColor: 'var(--t-code-bg)',
                    borderColor: 'var(--t-code-border)',
                    color: 'var(--t-code-success)',
                  }}
                >
                  {selectedPacket.payloadPreview}
                </pre>
              </div>
            )}
          </div>
        )}

        {activeTab === 'jwt' && (
          <div className="flex-1 min-w-0 overflow-y-auto p-3.5 space-y-3.5">
            {/* Live HTTP Tester */}
            <form
              onSubmit={handleRunHttpTest}
              className="p-3 border-2 space-y-2.5"
              style={{
                backgroundColor: 'var(--t-surface-inset)',
                borderColor: 'var(--t-border)',
              }}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="t-text-sm font-bold">HTTP Endpoint &amp; Bearer Auth Tester</h3>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setJwtInput(EXPIRED_SAMPLE_JWT)}
                    className="px-2.5 py-0.5 t-btn-accent t-text-xs font-bold whitespace-nowrap"
                  >
                    Load Expired Sample
                  </button>
                  {canLoadCampaignJwt && (
                    <button
                      type="button"
                      onClick={() => setJwtInput(caseDefaults.jwt)}
                      className="px-2.5 py-0.5 t-btn-primary t-text-xs font-bold whitespace-nowrap"
                    >
                      Load Unlocked Admin JWT
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={httpUrl}
                  onChange={(e) => setHttpUrl(e.target.value)}
                  aria-label="HTTP request URL"
                  className="flex-1 min-w-0 t-input px-2.5 py-1.5 t-text-mono"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 t-btn-primary t-text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5 shrink-0" />
                  <span>Send Request</span>
                </button>
              </div>

              <div>
                <label className="block t-text-xs font-bold mb-1" style={{ color: 'var(--t-text-muted)' }}>
                  Authorization: Bearer &lt;JWT&gt;
                </label>
                <textarea
                  rows={2}
                  value={jwtInput}
                  onChange={(e) => setJwtInput(e.target.value)}
                  spellCheck={false}
                  aria-label="JWT token input"
                  placeholder="Paste JWT (eyJ...) here to decode claims and test endpoints..."
                  className="w-full p-2 border-2 t-text-mono outline-none resize-none"
                  style={{
                    backgroundColor: 'var(--t-code-bg)',
                    borderColor: 'var(--t-code-border)',
                    color: 'var(--t-code-text)',
                  }}
                />
              </div>

              <div className="flex items-center justify-between gap-2 t-text-xs">
                <span className="t-text-mono truncate" style={{ color: 'var(--t-text-muted)' }}>
                  curl -i -H &quot;Authorization: Bearer ...&quot; {httpUrl}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const clean = jwtInput.replace(/^Bearer\s+/i, '').trim();
                    const cmd = `curl -i -H "Authorization: Bearer ${clean}" ${httpUrl}`;
                    navigator.clipboard?.writeText(cmd);
                    pushToast({
                      title: 'Copied curl Command',
                      detail: 'Ready to paste into TermSH.',
                      tone: 'info',
                    });
                  }}
                  className="px-2.5 py-0.5 t-btn t-text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <Copy className="w-3.5 h-3.5 shrink-0" />
                  <span>Copy curl</span>
                </button>
              </div>
            </form>

            {/* Real-Time JWT Claims Decoder */}
            <div
              className="p-3 border-2 space-y-2.5"
              style={{
                backgroundColor: 'var(--t-surface-inset)',
                borderColor: 'var(--t-border)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="t-text-sm font-bold">JWT Claims Inspector</h3>
                {parsedJwt && (
                  <span
                    className="t-text-xs font-bold px-2 py-0.5"
                    style={{
                      backgroundColor: parsedJwt.isExpired ? 'var(--t-alert-bg)' : 'var(--t-success-bg)',
                      color: parsedJwt.isExpired ? 'var(--t-alert)' : 'var(--t-success)',
                    }}
                  >
                    {parsedJwt.isExpired ? 'EXPIRED TOKEN' : 'VALID EXPIRY WINDOW'}
                  </span>
                )}
              </div>

              {parsedJwt ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <div>
                    <div className="t-text-xs font-bold mb-1" style={{ color: 'var(--t-text-muted)' }}>
                      Header (Algorithm)
                    </div>
                    <pre
                      className="p-2.5 border t-text-mono overflow-x-auto"
                      style={{
                        backgroundColor: 'var(--t-code-bg)',
                        borderColor: 'var(--t-code-border)',
                        color: 'var(--t-code-error)',
                      }}
                    >
                      {parsedJwt.header ? JSON.stringify(parsedJwt.header, null, 2) : 'Invalid header JSON'}
                    </pre>
                    <div className="t-text-xs font-bold mt-2 mb-1" style={{ color: 'var(--t-text-muted)' }}>
                      Signature Segment
                    </div>
                    <div
                      className="p-2 border t-text-mono break-all"
                      style={{
                        backgroundColor: 'var(--t-code-bg)',
                        borderColor: 'var(--t-code-border)',
                        color: 'var(--t-code-info)',
                      }}
                    >
                      {parsedJwt.signature}
                    </div>
                  </div>
                  <div>
                    <div className="t-text-xs font-bold mb-1" style={{ color: 'var(--t-text-muted)' }}>
                      Payload Claims
                    </div>
                    <pre
                      className="p-2.5 border t-text-mono overflow-x-auto"
                      style={{
                        backgroundColor: 'var(--t-code-bg)',
                        borderColor: 'var(--t-code-border)',
                        color: 'var(--t-code-success)',
                      }}
                    >
                      {parsedJwt.payload ? JSON.stringify(parsedJwt.payload, null, 2) : 'Invalid payload JSON'}
                    </pre>
                    {parsedJwt.expIso && (
                      <div className="mt-1.5 t-text-mono">
                        <span style={{ color: 'var(--t-text-muted)' }}>exp UTC: </span>
                        <span
                          className="font-bold"
                          style={{
                            color: parsedJwt.isExpired ? 'var(--t-alert)' : 'var(--t-success)',
                          }}
                        >
                          {parsedJwt.expIso}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="t-text-xs" style={{ color: 'var(--t-text-muted)' }}>
                  Paste a three-part JWT (`header.payload.signature`) above to inspect decoded claims.
                </div>
              )}
            </div>

            {/* HTTP Response Output */}
            {httpResponse && (
              <div
                className="p-3 border-2 space-y-2"
                style={{
                  backgroundColor: 'var(--t-surface-inset)',
                  borderColor: 'var(--t-border)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="t-text-sm font-bold">HTTP Response</span>
                  <span
                    className="t-text-mono font-bold px-2 py-0.5"
                    style={{
                      backgroundColor: httpResponse.ok ? 'var(--t-success-bg)' : 'var(--t-alert-bg)',
                      color: httpResponse.ok ? 'var(--t-success)' : 'var(--t-alert)',
                    }}
                  >
                    {httpResponse.error
                      ? httpResponse.statusText
                      : `HTTP/1.1 ${httpResponse.status} ${httpResponse.statusText}`}
                  </span>
                </div>
                <pre
                  className="p-2.5 border t-text-mono whitespace-pre-wrap break-words"
                  style={{
                    backgroundColor: 'var(--t-code-bg)',
                    borderColor: 'var(--t-code-border)',
                    color: 'var(--t-code-body)',
                  }}
                >
                  {httpResponse.error
                    ? httpResponse.error
                    : `${Object.entries(httpResponse.headers)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join('\n')}\n\n${httpResponse.body}`}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* Right: Node Inspector (always accessible across tabs) */}
        <aside
          className="w-[350px] shrink-0 border-l-2 p-3.5 overflow-y-auto space-y-3.5"
          style={{
            backgroundColor: 'var(--t-surface)',
            borderColor: 'var(--t-border)',
          }}
        >
          <div>
            <h3 className="t-heading-sm font-bold">{selectedNode.label}</h3>
            <p className="t-text-mono mt-0.5" style={{ color: 'var(--t-text-muted)' }}>
              Node ID: {selectedNode.id} · Role: {selectedNode.role}
            </p>
          </div>

          <div className="h-[2px]" style={{ backgroundColor: 'var(--t-border-subtle)' }} />

          {/* Interface & Live CIDR Preview */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <h4 className="t-text-xs font-bold">Interface &amp; CIDR Mask</h4>
              <span className="t-text-mono font-bold" style={{ color: 'var(--t-accent-text)' }}>
                {selectedNode.ip}/{selectedNode.mask}
              </span>
            </div>
            <label className="block t-text-xs font-semibold mb-1" style={{ color: 'var(--t-text-muted)' }}>
              Subnet Prefix (/{selectedNode.mask})
            </label>
            <select
              value={selectedNode.mask}
              onChange={(e) => handleMaskChange(Number(e.target.value))}
              aria-label="Subnet mask prefix"
              className="w-full t-input px-2.5 py-1.5 t-text-mono mb-2"
            >
              {[16, 20, 22, 24, 25, 26, 27, 28, 30].map((m) => (
                <option key={m} value={m}>
                  /{m} ({getCidrInfo(selectedNode.ip, m).maskStr})
                </option>
              ))}
            </select>
            <div
              className="p-2 t-bevel-inset t-text-mono space-y-1"
              style={{ backgroundColor: 'var(--t-surface-inset)' }}
            >
              <div className="flex justify-between gap-2 flex-wrap">
                <span style={{ color: 'var(--t-text-muted)' }}>Network</span>
                <span>{cidrInfo.network}</span>
              </div>
              <div className="flex justify-between gap-2 flex-wrap">
                <span style={{ color: 'var(--t-text-muted)' }}>Usable Range</span>
                <span className="font-bold text-right" style={{ color: 'var(--t-accent-text)' }}>
                  {cidrInfo.firstHost} – {cidrInfo.lastHost}
                </span>
              </div>
              <div className="flex justify-between gap-2 flex-wrap">
                <span style={{ color: 'var(--t-text-muted)' }}>Broadcast</span>
                <span>{cidrInfo.broadcast}</span>
              </div>
            </div>
          </div>

          {/* /etc/hosts Editor */}
          {selectedNode.hostsFile && (
            <>
              <div className="h-[2px]" style={{ backgroundColor: 'var(--t-border-subtle)' }} />
              <div>
                <h4 className="t-text-xs font-bold mb-2">/etc/hosts Overrides</h4>
                <div className="space-y-1.5 mb-2">
                  {Object.entries(selectedNode.hostsFile).map(([host, ip]) => (
                    <div
                      key={host}
                      className="flex items-center justify-between gap-2 px-2 py-1.5 t-bevel-inset t-text-mono"
                      style={{ backgroundColor: 'var(--t-surface-inset)' }}
                    >
                      <span className="truncate">
                        {ip}{' '}
                        <span className="font-bold" style={{ color: 'var(--t-accent-text)' }}>
                          {host}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveHost(host)}
                        title={`Remove ${host}`}
                        className="p-0.5 t-btn shrink-0"
                        style={{ color: 'var(--t-alert)' }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <form onSubmit={handleAddHost} className="flex items-center gap-1">
                  <input
                    type="text"
                    value={newHostIp}
                    onChange={(e) => setNewHostIp(e.target.value)}
                    placeholder="IP"
                    className="w-28 t-input px-2 py-1 t-text-mono"
                  />
                  <input
                    type="text"
                    value={newHostName}
                    onChange={(e) => setNewHostName(e.target.value)}
                    placeholder="hostname"
                    className="flex-1 min-w-0 t-input px-2 py-1 t-text-mono"
                  />
                  <button
                    type="submit"
                    title="Add hosts entry"
                    className="p-1.5 t-btn-primary shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </form>
              </div>
            </>
          )}

          {/* Routing Table */}
          {selectedNode.routes && (
            <>
              <div className="h-[2px]" style={{ backgroundColor: 'var(--t-border-subtle)' }} />
              <div>
                <h4 className="t-text-xs font-bold mb-2">Routing Table</h4>
                <div className="space-y-2">
                  {selectedNode.routes.map((route, idx) => (
                    <div
                      key={idx}
                      className="p-2 t-bevel-inset t-text-mono space-y-1"
                      style={{ backgroundColor: 'var(--t-surface-inset)' }}
                    >
                      <div style={{ color: 'var(--t-text-muted)' }}>
                        Destination: {route.cidr}
                      </div>
                      <div className="flex items-center gap-2">
                        <span style={{ color: 'var(--t-text-muted)' }}>via</span>
                        <input
                          type="text"
                          value={route.via}
                          onChange={(e) => handleUpdateRouteVia(idx, e.target.value)}
                          aria-label={`Next hop for ${route.cidr}`}
                          className="flex-1 t-input px-2 py-0.5 t-text-mono font-bold"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* Firewall Rules (Top-Down) */}
          {selectedNode.firewall && (
            <>
              <div className="h-[2px]" style={{ backgroundColor: 'var(--t-border-subtle)' }} />
              <div>
                <h4 className="t-text-xs font-bold mb-1">
                  Firewall Rules (Top-Down Order)
                </h4>
                <p className="t-text-xs mb-2" style={{ color: 'var(--t-text-muted)' }}>
                  Evaluated sequentially. First matching enabled rule wins.
                </p>
                <div className="space-y-1.5">
                  {selectedNode.firewall.map((rule, idx) => (
                    <div
                      key={rule.id}
                      className={`p-2 border-2 t-text-mono ${rule.enabled ? '' : 'opacity-55'}`}
                      style={{
                        backgroundColor: 'var(--t-surface-inset)',
                        borderColor: 'var(--t-border)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span
                          className="font-bold"
                          style={{
                            color: rule.action === 'ALLOW' ? 'var(--t-success)' : 'var(--t-alert)',
                          }}
                        >
                          #{idx + 1} {rule.action} {rule.proto}
                          {rule.dstPort ? `:${rule.dstPort}` : ''}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleMoveFirewallRule(idx, -1)}
                            disabled={idx === 0}
                            title="Move up"
                            className="p-0.5 t-btn disabled:opacity-35"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveFirewallRule(idx, 1)}
                            disabled={idx === selectedNode.firewall!.length - 1}
                            title="Move down"
                            className="p-0.5 t-btn disabled:opacity-35"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleFirewallRule(idx)}
                            className={`ml-1 px-2 py-0.5 t-text-xs font-bold ${
                              rule.enabled ? 't-btn-primary' : 't-btn'
                            }`}
                          >
                            {rule.enabled ? 'On' : 'Off'}
                          </button>
                        </div>
                      </div>
                      <div className="truncate" style={{ color: 'var(--t-text-muted)' }}>
                        {rule.srcCidr} -&gt; {rule.dstCidr}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* Listening Services & Bind Address */}
          {selectedNode.services && selectedNode.services.length > 0 && (
            <>
              <div className="h-[2px]" style={{ backgroundColor: 'var(--t-border-subtle)' }} />
              <div>
                <h4 className="t-text-xs font-bold mb-2">
                  Listening Services (ss -tlnp)
                </h4>
                <div className="space-y-2">
                  {selectedNode.services.map((svc) => (
                    <div
                      key={svc.port}
                      className="p-2.5 t-bevel-inset flex items-center justify-between gap-2 t-text-mono"
                      style={{ backgroundColor: 'var(--t-surface-inset)' }}
                    >
                      <div className="min-w-0">
                        <div className="font-bold truncate">{svc.name}</div>
                        <div
                          className="font-bold"
                          style={{
                            color:
                              svc.bindAddress === '127.0.0.1'
                                ? 'var(--t-warning)'
                                : 'var(--t-success)',
                          }}
                        >
                          {svc.bindAddress}:{svc.port}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggleBindAddress(svc.port)}
                        className="px-2.5 py-1 t-btn t-text-xs font-bold whitespace-nowrap shrink-0"
                      >
                        Bind {svc.bindAddress === '127.0.0.1' ? '0.0.0.0' : '127.0.0.1'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
