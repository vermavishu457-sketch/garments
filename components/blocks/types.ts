import type { ReactNode } from 'react';
import type { SiteSettings } from '@/lib/data/settings-schema';
import type { Locale } from '@/lib/i18n/routing';
import type { BlockInstance } from '@/lib/pagebuilder/types';

export type BlockContext = {
  locale: Locale;
  settings: SiteSettings;
  /** first block on the page → contains the LCP element: priority images, no entry animation */
  isFirst: boolean;
  /** rendering inside the admin preview (show hints for empty blocks) */
  preview: boolean;
};

export type BlockProps<P> = {
  block: BlockInstance;
  props: P;
  ctx: BlockContext;
  /** localized "Last updated: …" line for blocks that show it */
  updatedAt?: string;
};

export type BlockComponent<P> = (props: BlockProps<P>) => ReactNode | Promise<ReactNode>;
