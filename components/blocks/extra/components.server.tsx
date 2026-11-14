import { AnnouncementBar } from '../announcement-bar/AnnouncementBar';
import { BlogList } from '../blog-list/BlogList';
import { CustomHtml } from '../custom-html/CustomHtml';
import { Gallery } from '../gallery/Gallery';
import { MapBlock } from '../map/Map';
import { SavedSection } from '../saved-section/SavedSection';
import { Spacer } from '../spacer/Spacer';
import { Tabs } from '../tabs/Tabs';
import type { BlockComponent } from '../types';
import { Video } from '../video/Video';
import { Certifications } from './certifications/Certifications';

/** Render components for the block types defined in ./definitions.ts */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- heterogeneous registry; props are validated with Zod before render
export const EXTRA_BLOCK_COMPONENTS: Record<string, BlockComponent<any>> = {
  gallery: Gallery,
  video: Video,
  tabs: Tabs,
  certifications: Certifications,
  'blog-list': BlogList,
  map: MapBlock,
  'announcement-bar': AnnouncementBar,
  spacer: Spacer,
  'custom-html': CustomHtml,
  'saved-section': SavedSection,
};
