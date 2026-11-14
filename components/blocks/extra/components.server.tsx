import type { BlockComponent } from '../types';

/** Render components for the block types defined in ./definitions.ts */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- heterogeneous registry; props are validated with Zod before render
export const EXTRA_BLOCK_COMPONENTS: Record<string, BlockComponent<any>> = {};
