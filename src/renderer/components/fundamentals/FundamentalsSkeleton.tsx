import React from 'react';

interface FundamentalsSkeletonProps {
  variant: 'compact' | 'full';
}

export const FundamentalsSkeleton: React.FC<FundamentalsSkeletonProps> = ({ variant }) => {
  if (variant === 'compact') {
    return (
      <div className="fund-compact-root" aria-busy="true" aria-label="正在加载公司基本面">
        <div className="fund-skel-block" style={{ height: 117 }} />
        <div className="fund-skel-block" style={{ height: 206 }} />
        <div className="fund-skel-block" style={{ height: 180 }} />
        <div className="fund-skel-block" style={{ height: 150 }} />
        <div className="fund-skel-block" style={{ height: 150 }} />
      </div>
    );
  }

  return (
    <div className="fund-page" aria-busy="true" aria-label="正在加载公司基本面">
      <div className="fund-page-bar" />
      <div className="fund-tiles">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="fund-skel-block fund-tile" />
        ))}
      </div>
      <div className="fund-skel-block fund-stage" />
      <div className="fund-skel-block fund-page-mix" />
      <div className="fund-page-foot">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="fund-skel-block" style={{ height: 190 }} />
        ))}
      </div>
    </div>
  );
};
