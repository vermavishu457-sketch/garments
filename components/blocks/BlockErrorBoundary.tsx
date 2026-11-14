'use client';

import { Component, type ReactNode } from 'react';

/**
 * One boundary per block: a block that throws while rendering (bad data, a bug in
 * one component) is dropped and the rest of the page still renders.
 * In the admin preview the error is shown so it can be fixed.
 */
export class BlockErrorBoundary extends Component<
  { children: ReactNode; label: string; preview?: boolean },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    console.error(`[block:${this.props.label}] render failed`, error);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    if (!this.props.preview) return null;
    return (
      <div className="container my-4 rounded-lg border border-dashed border-red-400 bg-red-50 p-4 text-sm text-red-900">
        The “{this.props.label}” block could not be rendered. Check its settings.
      </div>
    );
  }
}
