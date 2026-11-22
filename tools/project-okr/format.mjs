import { createHash } from 'node:crypto';
import { parseReview as parseMarkdownReview } from '../../electron/shared-with-frontend/project-okr-format.mjs';

export {
  ReviewError,
  hasFields,
  replaceProgress,
} from '../../electron/shared-with-frontend/project-okr-format.mjs';

export const digest = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

export const parseReview = (content) => {
  const review = parseMarkdownReview(content);
  const withHash = (region) => ({ ...region, hash: digest(region.fullText) });
  return {
    ...review,
    definitionSection: withHash(review.definitionSection),
    progressSections: new Map(
      [...review.progressSections].map(([id, section]) => [id, withHash(section)]),
    ),
    metrics: Object.fromEntries(
      Object.entries(review.metrics).map(([id, metric]) => [id, digest(metric)]),
    ),
  };
};
