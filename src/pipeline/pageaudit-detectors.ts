/**
 * The page-audit detectors of src/analysis/audit, composed into the crawler's
 * `PageAuditDetectors` port. The page HTML and text exist only inside these calls.
 */
import { detectDisclosures } from '../analysis/audit/disclosures.ts';
import {
  citedUnitHtml,
  contentHtml,
  naverHeaderLabels,
  pageText,
  youtubeDescription,
} from '../analysis/audit/html.ts';
import {
  contentHash,
  imageEdges,
  isScriptRendered,
  pageLanguage,
  pageType,
  publishDate,
  visibleChars,
} from '../analysis/audit/page-meta.ts';
import {
  blogIdentity,
  brandMentions,
  businessBlog,
  hostOf,
  sellerMatches,
} from '../analysis/audit/seller.ts';
import { copiedPairs, indexPage, pairableSentences } from '../analysis/audit/sentences.ts';
import { htmlToText } from './pagecheck.ts';
import type {
  AuditTarget,
  FetchedFindings,
  FetchedPage,
  PageAuditDetectors,
  UnfetchedFindings,
} from './pageaudit.ts';

const HTML_TITLE = /<title[^>]*>([\s\S]*?)<\/title>/i;

function citingEntities(target: AuditTarget) {
  const byId = new Map(
    target.citedBy.flatMap((answer) => answer.entities).map((entity) => [entity.id, entity]),
  );
  return [...byId.values()];
}

function citingCategories(target: AuditTarget): string[] {
  return [...new Set(target.citedBy.flatMap((answer) => answer.categories))];
}

/** og:title, else the document title. */
function pageTitle(html: string, ogTitle: string | null): string | null {
  if (ogTitle !== null && ogTitle !== '') return ogTitle;
  const title = HTML_TITLE.exec(html)?.[1];
  if (title === undefined) return null;
  const text = htmlToText(title).replace(/\s+/g, ' ').trim();
  return text === '' ? null : text;
}

/**
 * Reads one fetched page the way the first page audit (2026-12-13 edition) did: the cited unit's
 * post body, Naver's header labels in front of its text, a video's description added, and copied
 * pairs against every citing answer.
 */
export function inspectFetched(page: FetchedPage, target: AuditTarget): FetchedFindings {
  const host = hostOf(page.url);
  const type = pageType(host, target.genrankType, page.html);
  const content = contentHtml(citedUnitHtml(page.url, page.html));
  const body = pageText(content);
  const text = type === 'video' ? `${body}\n${youtubeDescription(page.html)}` : body;
  const identity = blogIdentity(page.url, page.html);
  const entities = citingEntities(target);
  const textChars = visibleChars(text);
  const indexed = indexPage(pairableSentences(text));
  return {
    pageType: type,
    textChars,
    scriptRendered: isScriptRendered(textChars),
    title: pageTitle(page.html, identity.postTitle),
    contentHash: contentHash(text),
    language: pageLanguage(text),
    publishDate: publishDate(page.html),
    disclosures: detectDisclosures(`${naverHeaderLabels(page.html)}\n${text}`, content),
    sellerOwned: sellerMatches({ host, identity }, entities),
    businessBlog: businessBlog(identity, citingCategories(target)),
    brandMentions: brandMentions(text, entities),
    bannerImageCandidate: imageEdges(content).bannerShapedAtEdge,
    pairs: target.citedBy.flatMap((answer) =>
      copiedPairs(
        {
          questionSlug: answer.questionSlug,
          surfaceId: answer.surfaceId,
          text: answer.responseText,
        },
        indexed,
      ),
    ),
  };
}

/** Without page text, the type comes from the host and GenRank, and sellers from website or host. */
export function inspectUnfetched(target: AuditTarget): UnfetchedFindings {
  const host = hostOf(target.url);
  return {
    pageType: pageType(host, target.genrankType, null),
    sellerOwned: sellerMatches({ host, identity: null }, citingEntities(target)),
  };
}

export const AUDIT_DETECTORS: PageAuditDetectors = { inspectFetched, inspectUnfetched };
