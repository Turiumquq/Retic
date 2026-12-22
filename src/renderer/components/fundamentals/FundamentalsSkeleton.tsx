import React from 'react';

interface FundamentalsSkeletonProps {
  variant: 'compact' | 'full';
}

export const FundamentalsSkeleton: React.FC<FundamentalsSkeletonProps> = ({ variant }) => {
  if (variant === 'compact') {
    return (
      <div className="fund-compact-root" aria-busy="true" aria-label="正在加载公司基本面">
        <div className="fund-skel-block" style={{ height: 112 }} />
        <div className="fund-skel-block" style={{ height: 218 }} />
        <div className="fund-skel-block" style={{ height: 188 }} />
        <div className="fund-skel-block" style={{ height: 118 }} />
      </div>
    );
  }

  return (
    <div className="fund-bento-grid" aria-busy="true" aria-label="正在加载公司基本面">
      <div className="fund-skel-block fund-area-profile" />
      <div className="fund-area-kpis">
        <div className="fund-skel-block" />
        <div className="fund-skel-block" />
        <div className="fund-skel-block" />
        <div className="fund-skel-block" />
        <div className="fund-skel-block" />
        <div className="fund-skel-block" />
      </div>
      <div className="fund-skel-block fund-area-valuation" />
      <div className="fund-skel-block fund-area-revprofit" />
      <div className="fund-skel-block fund-area-treemap" />
      <div className="fund-skel-block fund-area-waffle" />
      <div className="fund-skel-block fund-area-heatmap" />
      <div className="fund-skel-block fund-area-dividend" />
    </div>
  );
};
