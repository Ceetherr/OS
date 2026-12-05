import React, { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, ClipboardCheck, GitBranch, Lock } from 'lucide-react';
import { useTraceOS } from '../engine/store';
import type { TimelineNodeDef } from '../types/campaign';

const APP_BUTTON_LABELS: Record<TimelineNodeDef['targetApp'], string> = {
  term: 'Open TermSH',
  hex: 'Open HexPeek',
  sql: 'Open QueryBench',
  net: 'Open NetOps',
};

// 3 columns x 2 rows snake layout mapped cleanly onto a 1000x540 SVG viewBox
const NODE_SLOTS = [
  { col: 0, row: 0, cx: 165, cy: 132 },
  { col: 1, row: 0, cx: 500, cy: 132 },
  { col: 2, row: 0, cx: 835, cy: 132 },
  { col: 2, row: 1, cx: 835, cy: 408 },
  { col: 1, row: 1, cx: 500, cy: 408 },
  { col: 0, row: 1, cx: 165, cy: 408 },
];

export function CaseBoard() {
  const {
    campaigns,
    campaign,
    activeCampaignId,
    switchCampaign,
    solvedIds,
    openApp,
    setActivePuzzleId,
  } = useTraceOS();

  const timeline = useMemo(() => campaign.timeline || [], [campaign.timeline]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const confirmedCount = useMemo(
    () => timeline.filter((n) => solvedIds.includes(n.requiredPuzzleId)).length,
    [timeline, solvedIds]
  );

  const indexMap = useMemo(() => {
    const map = new Map<string, number>();
    timeline.forEach((n, i) => map.set(n.id, i));
    return map;
  }, [timeline]);

  const edges = useMemo(() => {
    const list: Array<{
      id: string;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      active: boolean;
    }> = [];

    timeline.forEach((node, idx) => {
      const fromSlot = NODE_SLOTS[idx];
      if (!fromSlot || !node.linksTo) return;
      const fromSolved = solvedIds.includes(node.requiredPuzzleId);
      node.linksTo.forEach((targetId) => {
        const toIdx = indexMap.get(targetId);
        if (toIdx === undefined) return;
        const toSlot = NODE_SLOTS[toIdx];
        const toNode = timeline[toIdx];
        if (!toSlot || !toNode) return;
        const toSolved = solvedIds.includes(toNode.requiredPuzzleId);
        list.push({
          id: `${node.id}->${targetId}`,
          x1: fromSlot.cx,
          y1: fromSlot.cy,
          x2: toSlot.cx,
          y2: toSlot.cy,
          active: fromSolved && toSolved,
        });
      });
    });
    return list;
  }, [timeline, indexMap, solvedIds]);

  const selectedNode = useMemo(() => {
    if (!selectedNodeId) {
      const latestUnlocked = [...timeline]
        .reverse()
        .find((n) => solvedIds.includes(n.requiredPuzzleId));
      return latestUnlocked || timeline[0] || null;
    }
    return timeline.find((n) => n.id === selectedNodeId) || timeline[0] || null;
  }, [timeline, selectedNodeId, solvedIds]);

  const selectedUnlocked = selectedNode
    ? solvedIds.includes(selectedNode.requiredPuzzleId)
    : false;

  return (
    <div
      className="flex flex-col h-full t-case-surface t-case-file"
      style={{ backgroundColor: 'var(--t-case-bg)', color: 'var(--t-case-text)' }}
    >
      {/* Top Toolbar */}
      <div
        className="min-h-[44px] shrink-0 px-3 py-1.5 border-b-2 flex flex-wrap items-center justify-between gap-2"
        style={{
          backgroundColor: 'var(--t-case-surface)',
          borderColor: 'var(--t-case-border)',
        }}
      >
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <GitBranch className="w-4 h-4 shrink-0" style={{ color: 'var(--t-accent-text)' }} />
          <span className="t-heading-sm font-bold">
            Incident Timeline Board
          </span>
          <span style={{ color: 'var(--t-case-border)' }}>·</span>
          <span className="t-text-xs font-bold" style={{ color: 'var(--t-info)' }}>
            {confirmedCount}/{timeline.length} Events Confirmed
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1">
            {campaigns.map((c, idx) => {
              const active = c.campaignId === activeCampaignId;
              return (
                <button
                  key={c.campaignId}
                  type="button"
                  onClick={() => switchCampaign(c.campaignId)}
                  className={`px-2.5 py-1 t-text-xs font-bold whitespace-nowrap shrink-0 ${
                    active ? 't-btn-primary' : 't-btn'
                  }`}
                >
                  Case 0{idx + 1}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => openApp('tracker')}
            className="px-2.5 py-1 t-btn t-text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <ClipboardCheck className="w-3.5 h-3.5" style={{ color: 'var(--t-accent-text)' }} />
            <span>Objectives</span>
          </button>
        </div>
      </div>

      {/* Main SVG-Linked Timeline Board */}
      <div className="flex-1 min-h-0 overflow-auto p-4 t-case-board-canvas">
        {timeline.length === 0 ? (
          <div
            className="p-6 border-2 t-text-xs"
            style={{
              backgroundColor: 'var(--t-case-card)',
              borderColor: 'var(--t-case-border)',
              color: 'var(--t-case-muted)',
            }}
          >
            No timeline events defined for this case.
          </div>
        ) : (
          <div
            className="relative mx-auto w-[1000px] h-[540px] border-2"
            style={{
              backgroundColor: 'var(--t-case-surface)',
              borderColor: 'var(--t-case-border)',
            }}
          >
            {/* SVG Causal Connectors */}
            <svg
              viewBox="0 0 1000 540"
              className="absolute inset-0 w-full h-full pointer-events-none"
            >
              <defs>
                <marker
                  id="tl-arrow-active"
                  markerWidth="7"
                  markerHeight="7"
                  refX="6"
                  refY="3.5"
                  orient="auto"
                >
                  <polygon points="0 0, 7 3.5, 0 7" fill="var(--t-case-edge-active)" />
                </marker>
                <marker
                  id="tl-arrow-dim"
                  markerWidth="7"
                  markerHeight="7"
                  refX="6"
                  refY="3.5"
                  orient="auto"
                >
                  <polygon points="0 0, 7 3.5, 0 7" fill="var(--t-case-edge-dim)" />
                </marker>
              </defs>

              {edges.map((edge) => {
                const dx = edge.x2 - edge.x1;
                const dy = edge.y2 - edge.y1;
                const len = Math.hypot(dx, dy) || 1;
                const trim = Math.abs(dy) > 40 ? 116 : 152;
                const ex = edge.x2 - (dx / len) * trim;
                const ey = edge.y2 - (dy / len) * trim;
                return (
                  <line
                    key={edge.id}
                    x1={edge.x1}
                    y1={edge.y1}
                    x2={ex}
                    y2={ey}
                    stroke={edge.active ? 'var(--t-case-edge-active)' : 'var(--t-case-edge-dim)'}
                    strokeWidth={edge.active ? 2.5 : 1.75}
                    strokeDasharray={edge.active ? undefined : '5 5'}
                    markerEnd={
                      edge.active ? 'url(#tl-arrow-active)' : 'url(#tl-arrow-dim)'
                    }
                  />
                );
              })}
            </svg>

            {/* Timeline Event Nodes */}
            {timeline.slice(0, NODE_SLOTS.length).map((node, idx) => {
              const slot = NODE_SLOTS[idx];
              const unlocked = solvedIds.includes(node.requiredPuzzleId);
              const isSelected = selectedNode?.id === node.id;
              const leftPct = ((slot.cx - 145) / 1000) * 100;
              const topPct = ((slot.cy - 108) / 540) * 100;

              return (
                <div
                  key={node.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedNodeId(node.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedNodeId(node.id);
                    }
                  }}
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    width: '29%',
                    height: '40%',
                    backgroundColor: unlocked ? 'var(--t-case-card)' : 'var(--t-surface-3)',
                    borderColor: isSelected
                      ? 'var(--t-primary-bg)'
                      : unlocked
                      ? 'var(--t-case-border)'
                      : 'var(--t-border-subtle)',
                    boxShadow: isSelected ? 'var(--t-shadow-btn)' : undefined,
                  }}
                  className="absolute p-2.5 border-2 flex flex-col justify-between overflow-hidden transition-colors cursor-pointer"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 t-text-xs">
                      <span
                        className="font-bold"
                        style={{ color: unlocked ? 'var(--t-warning)' : 'var(--t-text-dim)' }}
                      >
                        {node.time}
                      </span>
                      <span
                        className="flex items-center gap-1 font-bold"
                        style={{ color: unlocked ? 'var(--t-success)' : 'var(--t-text-dim)' }}
                      >
                        {unlocked ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>[{node.requiredPuzzleId}]</span>
                          </>
                        ) : (
                          <>
                            <Lock className="w-3.5 h-3.5" />
                            <span>[{node.requiredPuzzleId}]</span>
                          </>
                        )}
                      </span>
                    </div>

                    {unlocked ? (
                      <>
                        <div className="t-text-sm font-bold leading-snug" style={{ color: 'var(--t-case-text)' }}>
                          {node.title}
                        </div>
                        <div className="t-text-xs font-semibold" style={{ color: 'var(--t-info)' }}>
                          {node.actor}
                        </div>
                        <p className="t-text-xs leading-snug line-clamp-2" style={{ color: 'var(--t-case-muted)' }}>
                          {node.summary}
                        </p>
                      </>
                    ) : (
                      <>
                        <div className="t-text-sm font-bold" style={{ color: 'var(--t-text-dim)' }}>
                          [REDACTED EVENT]
                        </div>
                        <p className="t-text-xs leading-snug line-clamp-2" style={{ color: 'var(--t-text-dim)' }}>
                          Solve Objective {node.requiredPuzzleId} to confirm forensic link.
                        </p>
                      </>
                    )}
                  </div>

                  <div className="flex items-center justify-end pt-1">
                    {unlocked ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openApp(node.targetApp, node.targetPayload);
                        }}
                        className="px-2.5 py-0.5 t-btn-primary t-text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0"
                      >
                        <span>{APP_BUTTON_LABELS[node.targetApp]}</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActivePuzzleId(node.requiredPuzzleId);
                          openApp('tracker');
                        }}
                        className="px-2.5 py-0.5 t-btn t-text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        Go to {node.requiredPuzzleId}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Selected Event Inspector Strip */}
      {selectedNode && (
        <div
          className="shrink-0 px-4 py-2.5 border-t-2 flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--t-case-surface)',
            borderColor: 'var(--t-case-border)',
          }}
        >
          <div className="flex-1 min-w-0">
            <div className="flex items-center flex-wrap gap-2 t-text-xs">
              <span className="font-bold shrink-0" style={{ color: 'var(--t-warning)' }}>
                {selectedNode.time}
              </span>
              <span style={{ color: 'var(--t-case-border)' }}>·</span>
              <span className="font-bold" style={{ color: 'var(--t-case-text)' }}>
                {selectedUnlocked ? selectedNode.title : `Locked Node (${selectedNode.requiredPuzzleId})`}
              </span>
              {selectedUnlocked && (
                <>
                  <span style={{ color: 'var(--t-case-border)' }}>·</span>
                  <span className="font-semibold" style={{ color: 'var(--t-info)' }}>
                    {selectedNode.actor}
                  </span>
                </>
              )}
            </div>
            <p className="t-text-xs mt-0.5 leading-snug" style={{ color: 'var(--t-case-muted)' }}>
              {selectedUnlocked
                ? selectedNode.summary
                : `Complete Objective ${selectedNode.requiredPuzzleId} in CaseTracker to unlock this timeline artifact.`}
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              if (selectedUnlocked) {
                openApp(selectedNode.targetApp, selectedNode.targetPayload);
              } else {
                setActivePuzzleId(selectedNode.requiredPuzzleId);
                openApp('tracker');
              }
            }}
            className="px-3 py-1.5 t-btn-primary t-text-xs font-bold whitespace-nowrap shrink-0"
          >
            {selectedUnlocked
              ? APP_BUTTON_LABELS[selectedNode.targetApp]
              : `Open Objective ${selectedNode.requiredPuzzleId}`}
          </button>
        </div>
      )}
    </div>
  );
}
