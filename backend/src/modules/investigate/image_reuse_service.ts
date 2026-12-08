import crypto from 'node:crypto';
import { RowDataPacket } from 'mysql2/promise';
import { getApplicationPool } from '../../config/database';
import { canonicalImageAssetKey } from './url_retriever';

const HEX_POPCOUNT = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

export interface StoredImageHashRow extends RowDataPacket {
  id: number;
  investigation_id: string | null;
  canonical_url_key: string | null;
  listing_url: string | null;
  marketplace: string | null;
  product_title: string | null;
  image_sha256: string;
  perceptual_dhash: string | null;
  created_at: string;
}

export interface ImageReuseCandidate {
  investigation_id?: string | null;
  canonical_url_key?: string | null;
  listing_url?: string | null;
  marketplace?: string | null;
  product_title?: string | null;
  image_sha256: string;
  perceptual_dhash?: string | null;
}

export interface ImageReuseMatch {
  investigation_id: string | null;
  marketplace: string | null;
  product_title: string | null;
  listing_url: string | null;
  match_type: 'EXACT_SHA256' | 'PERCEPTUAL_DHASH';
  hamming_distance: number | null;
}

export interface ImageReuseResult {
  phash: string | null;
  hash_algorithm: 'DHASH_64' | 'SHA256_CONTENT' | 'NONE';
  duplicates_found_in_catalogue: number;
  reuse_status:
    | 'NOT_EVALUATED'
    | 'UNASSESSED_DB_OFFLINE'
    | 'UNIQUE_LISTING_PHOTO'
    | 'REUSED_ACROSS_LISTINGS';
  explanation: string;
  matched_listings?: ImageReuseMatch[];
}

/**
 * Computes exact bit-level Hamming distance between two 16-char (64-bit) hex hashes.
 * Returns null if either hash is missing or malformed.
 */
export function computeHammingDistanceHex(hashA?: string | null, hashB?: string | null): number | null {
  if (!hashA || !hashB) return null;
  const a = hashA.trim().toLowerCase();
  const b = hashB.trim().toLowerCase();
  if (a.length !== 16 || b.length !== 16 || !/^[0-9a-f]{16}$/.test(a) || !/^[0-9a-f]{16}$/.test(b)) {
    return null;
  }
  let dist = 0;
  for (let i = 0; i < 16; i++) {
    const xor = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    dist += HEX_POPCOUNT[xor];
  }
  return dist;
}

export function normalizeCanonicalUrlKey(rawUrl?: string | null): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    const u = new URL(rawUrl.trim());
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const cleanPath = u.pathname.replace(/\/+$/, '');
    return `${host}${cleanPath}`.slice(0, 255);
  } catch {
    return canonicalImageAssetKey(rawUrl).slice(0, 255) || null;
  }
}

export function computeImageSha256(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/**
 * Compares a target image fingerprint against stored candidates across distinct listings.
 * Self-matches on the same canonical URL key or investigation ID are excluded.
 */
export function findCrossListingMatches(
  target: {
    imageSha256: string;
    perceptualDhash?: string | null;
    canonicalUrlKey?: string | null;
    investigationId?: string | null;
  },
  candidates: ImageReuseCandidate[],
  dhashThreshold: number = 5
): ImageReuseMatch[] {
  const matches: ImageReuseMatch[] = [];
  const seenKeys = new Set<string>();

  for (const cand of candidates) {
    if (target.investigationId && cand.investigation_id && cand.investigation_id === target.investigationId) {
      continue;
    }
    if (target.canonicalUrlKey && cand.canonical_url_key && cand.canonical_url_key === target.canonicalUrlKey) {
      continue;
    }

    const isExactSha = cand.image_sha256.toLowerCase() === target.imageSha256.toLowerCase();
    const dhashDist = computeHammingDistanceHex(target.perceptualDhash, cand.perceptual_dhash);
    const isNearDhash = dhashDist !== null && dhashDist <= dhashThreshold;

    if (!isExactSha && !isNearDhash) continue;

    const dedupeKey = cand.canonical_url_key || cand.investigation_id || `${cand.image_sha256}:${cand.product_title || ''}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    matches.push({
      investigation_id: cand.investigation_id ?? null,
      marketplace: cand.marketplace ?? null,
      product_title: cand.product_title ?? null,
      listing_url: cand.listing_url ?? null,
      match_type: isExactSha ? 'EXACT_SHA256' : 'PERCEPTUAL_DHASH',
      hamming_distance: dhashDist,
    });
  }

  return matches;
}

export class ImageReuseService {
  /**
   * Checks cross-listing perceptual & cryptographic reuse against `listing_image_hashes`
   * and records the current fingerprint when DB is reachable.
   * Never fabricates uniqueness when the database is unavailable.
   */
  async evaluateAndRecordReuse(params: {
    imageBuffer?: Buffer | null;
    imageSha256?: string | null;
    perceptualDhash?: string | null;
    listingUrl?: string | null;
    marketplace?: string | null;
    productTitle?: string | null;
    investigationId?: string | null;
  }): Promise<ImageReuseResult> {
    const sha256 =
      params.imageSha256 ||
      (params.imageBuffer && params.imageBuffer.length > 0 ? computeImageSha256(params.imageBuffer) : null);

    const validDhash =
      params.perceptualDhash && /^[0-9a-f]{16}$/i.test(params.perceptualDhash.trim())
        ? params.perceptualDhash.trim().toLowerCase()
        : null;

    if (!sha256 && !validDhash) {
      return {
        phash: null,
        hash_algorithm: 'NONE',
        duplicates_found_in_catalogue: 0,
        reuse_status: 'NOT_EVALUATED',
        explanation: 'No decodable image fingerprint available for cross-listing reuse lookup.',
      };
    }

    const displayHash = validDhash || (sha256 ? sha256.slice(0, 16) : null);
    const hashAlgorithm: 'DHASH_64' | 'SHA256_CONTENT' = validDhash ? 'DHASH_64' : 'SHA256_CONTENT';
    const canonicalUrlKey = normalizeCanonicalUrlKey(params.listingUrl);

    try {
      const pool = getApplicationPool();
      const [rows] = await pool.query<StoredImageHashRow[]>(
        `SELECT id, investigation_id, canonical_url_key, listing_url, marketplace, product_title, image_sha256, perceptual_dhash, created_at
         FROM listing_image_hashes
         WHERE image_sha256 = ? OR perceptual_dhash IS NOT NULL
         ORDER BY created_at DESC
         LIMIT 500`,
        [sha256 || '']
      );

      const matches = findCrossListingMatches(
        {
          imageSha256: sha256 || '',
          perceptualDhash: validDhash,
          canonicalUrlKey,
          investigationId: params.investigationId ?? null,
        },
        rows || []
      );

      if (sha256) {
        const alreadyIndexed = (rows || []).some(
          (r) =>
            r.image_sha256.toLowerCase() === sha256.toLowerCase() &&
            ((canonicalUrlKey && r.canonical_url_key === canonicalUrlKey) ||
              (params.investigationId && r.investigation_id === params.investigationId))
        );
        if (!alreadyIndexed) {
          await pool.query(
            `INSERT INTO listing_image_hashes (
              investigation_id, canonical_url_key, listing_url, marketplace,
              product_title, image_sha256, perceptual_dhash, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, NOW(3))`,
            [
              params.investigationId || null,
              canonicalUrlKey,
              params.listingUrl ? params.listingUrl.slice(0, 1024) : null,
              params.marketplace || null,
              params.productTitle ? params.productTitle.slice(0, 500) : null,
              sha256,
              validDhash,
            ]
          );
        }
      }

      if (matches.length > 0) {
        return {
          phash: displayHash,
          hash_algorithm: hashAlgorithm,
          duplicates_found_in_catalogue: matches.length,
          reuse_status: 'REUSED_ACROSS_LISTINGS',
          matched_listings: matches.slice(0, 5),
          explanation: `Image fingerprint matches ${matches.length} previously scanned listing(s) in catalogue history (verified via ${validDhash ? '64-bit dHash & SHA-256' : 'SHA-256'}).`,
        };
      }

      return {
        phash: displayHash,
        hash_algorithm: hashAlgorithm,
        duplicates_found_in_catalogue: 0,
        reuse_status: 'UNIQUE_LISTING_PHOTO',
        matched_listings: [],
        explanation: `No cross-listing image reuse found across ${rows?.length ?? 0} indexed product images.`,
      };
    } catch (err: any) {
      return {
        phash: displayHash,
        hash_algorithm: hashAlgorithm,
        duplicates_found_in_catalogue: 0,
        reuse_status: 'UNASSESSED_DB_OFFLINE',
        explanation: 'Cross-listing image reuse index unavailable in offline mode; uniqueness is marked unassessed without fabrication.',
      };
    }
  }
}

export const imageReuseService = new ImageReuseService();
