-- Requests no longer mirror fulfillment progress. Normalize old records and
-- remove event entries that captured those order driven states.
UPDATE "MarketplaceRequest"
SET "status" = 'OFFER_ACCEPTED'
WHERE "status" IN ('IN_PROGRESS', 'COMPLETED');

DELETE FROM "RequestEvent"
WHERE "fromState" IN ('IN_PROGRESS', 'COMPLETED')
   OR "toState" IN ('IN_PROGRESS', 'COMPLETED');

UPDATE "AccountClosureRequest"
SET "blockers" = COALESCE((
  SELECT jsonb_agg(blocker)
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof("AccountClosureRequest"."blockers") = 'array' THEN "AccountClosureRequest"."blockers" ELSE '[]'::jsonb END) AS entries(blocker)
  WHERE blocker->>'type' <> 'ACTIVE_ORDER'
), '[]'::jsonb)
WHERE "blockers" @> '[{"type":"ACTIVE_ORDER"}]'::jsonb;

UPDATE "AuditEvent"
SET "details" = jsonb_set(
  jsonb_set(
    jsonb_set("details", '{blockers}', COALESCE((
      SELECT jsonb_agg(blocker) FROM jsonb_array_elements(CASE WHEN jsonb_typeof("details"->'blockers') = 'array' THEN "details"->'blockers' ELSE '[]'::jsonb END) AS entries(blocker)
      WHERE blocker->>'type' <> 'ACTIVE_ORDER'
    ), '[]'::jsonb), false),
    '{previousBlockers}', COALESCE((
      SELECT jsonb_agg(blocker) FROM jsonb_array_elements(CASE WHEN jsonb_typeof("details"->'previousBlockers') = 'array' THEN "details"->'previousBlockers' ELSE '[]'::jsonb END) AS entries(blocker)
      WHERE blocker->>'type' <> 'ACTIVE_ORDER'
    ), '[]'::jsonb), false),
  '{currentBlockers}', COALESCE((
    SELECT jsonb_agg(blocker) FROM jsonb_array_elements(CASE WHEN jsonb_typeof("details"->'currentBlockers') = 'array' THEN "details"->'currentBlockers' ELSE '[]'::jsonb END) AS entries(blocker)
    WHERE blocker->>'type' <> 'ACTIVE_ORDER'
  ), '[]'::jsonb), false)
WHERE "details" @> '{"blockers":[{"type":"ACTIVE_ORDER"}]}'::jsonb
   OR "details" @> '{"previousBlockers":[{"type":"ACTIVE_ORDER"}]}'::jsonb
   OR "details" @> '{"currentBlockers":[{"type":"ACTIVE_ORDER"}]}'::jsonb;

ALTER TYPE "RequestStatus" RENAME TO "RequestStatus_old";
CREATE TYPE "RequestStatus" AS ENUM ('PUBLISHED', 'OFFERS_RECEIVED', 'OFFER_ACCEPTED', 'CANCELLED');

ALTER TABLE "MarketplaceRequest" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "MarketplaceRequest" ALTER COLUMN "status" TYPE "RequestStatus"
  USING "status"::text::"RequestStatus";
ALTER TABLE "MarketplaceRequest" ALTER COLUMN "status" SET DEFAULT 'PUBLISHED';

ALTER TABLE "RequestEvent" ALTER COLUMN "fromState" TYPE "RequestStatus"
  USING "fromState"::text::"RequestStatus";
ALTER TABLE "RequestEvent" ALTER COLUMN "toState" TYPE "RequestStatus"
  USING "toState"::text::"RequestStatus";

DROP TYPE "RequestStatus_old";
