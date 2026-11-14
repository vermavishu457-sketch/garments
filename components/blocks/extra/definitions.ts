/**
 * Additional block definitions (gallery, video, tabs, blog list, map, certifications,
 * announcement bar, custom HTML, spacer, saved section).
 * Kept in a separate module so the core registry stays small and readable.
 */
import { definition as announcementBar } from '@/components/blocks/announcement-bar/schema';
import { definition as blogList } from '@/components/blocks/blog-list/schema';
import { definition as customHtml } from '@/components/blocks/custom-html/schema';
import { definition as gallery } from '@/components/blocks/gallery/schema';
import { definition as map } from '@/components/blocks/map/schema';
import { definition as savedSection } from '@/components/blocks/saved-section/schema';
import { definition as spacer } from '@/components/blocks/spacer/schema';
import { definition as tabs } from '@/components/blocks/tabs/schema';
import { definition as video } from '@/components/blocks/video/schema';
import type { BlockDefinition } from '@/lib/pagebuilder/define';
import { definition as certifications } from './certifications/schema';

export const EXTRA_BLOCK_DEFINITIONS: BlockDefinition[] = [
  gallery,
  video,
  tabs,
  certifications,
  blogList,
  map,
  announcementBar,
  spacer,
  customHtml,
  savedSection,
] as BlockDefinition[];
