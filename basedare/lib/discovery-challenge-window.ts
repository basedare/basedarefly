import { getActionSportsCommunitySparkByStreamId } from './action-sports-community-sparks';
import { isPublicFacingDareTitle } from './creator-mission-policy';

export type ChallengeDeadline = {
  kind: 'challenge-closes';
  expiresAt: string;
  checkedAt: string;
};

type CuratedChallengeSource = {
  title: string;
  streamId: string | null;
  bounty: number;
  tag: string | null;
  status: string;
  shortId: string | null;
  outcomeContractFamily: string | null;
  expiresAt: Date | null;
  venue: { slug: string; status: string } | null;
};

/**
 * Caller reads only public, unoccupied, zero-reward PENDING challenges. V1 is
 * deliberately scoped to the current operator-authored Community Spark
 * catalogue. Those genuine free records use isSimulated to avoid payment rails;
 * the exact canonical catalogue/venue binding, not that flag, establishes scope.
 * Expiry describes the Play window, not venue hours or personal play access.
 */
export function projectCuratedChallengeDeadline(
  row: CuratedChallengeSource,
  checkedAt: Date,
): ChallengeDeadline | null {
  const spark = getActionSportsCommunitySparkByStreamId(row.streamId);
  const until = row.expiresAt?.getTime();
  const checked = checkedAt.getTime();
  if (
    row.status !== 'PENDING' ||
    row.bounty !== 0 ||
    row.tag !== 'community' ||
    !row.shortId ||
    row.outcomeContractFamily !== 'EXPERIENCE_EXECUTION' ||
    !isPublicFacingDareTitle(row.title) ||
    !spark?.isCurrentVersion ||
    row.venue?.status !== 'ACTIVE' ||
    row.venue.slug !== spark.venueSlug ||
    until === undefined || !Number.isFinite(until) ||
    !Number.isFinite(checked) || until <= checked
  ) return null;
  return {
    kind: 'challenge-closes',
    expiresAt: row.expiresAt!.toISOString(),
    checkedAt: checkedAt.toISOString(),
  };
}
