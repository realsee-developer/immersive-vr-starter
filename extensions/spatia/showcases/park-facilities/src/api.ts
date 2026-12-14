import { requestShowcaseData } from '../../../src/lib/showcase-client'
export const readParkTour = (signal: AbortSignal) => requestShowcaseData<{ work: unknown; labels: unknown }>('park-facilities', 'tour', signal)
