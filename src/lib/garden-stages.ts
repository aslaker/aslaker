/** A digital-garden idea's stages, in growth order. Safe to import in the browser. */
export const GARDEN_STAGES = ['seed', 'growing', 'ready', 'published'] as const
export type GardenStage = (typeof GARDEN_STAGES)[number]
