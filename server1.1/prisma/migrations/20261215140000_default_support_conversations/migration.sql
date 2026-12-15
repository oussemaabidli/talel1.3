-- New conversations are created for Client–Host support only. Existing marketplace
-- conversation rows are retained for historical integrity.
ALTER TABLE "Conversation" ALTER COLUMN "type" SET DEFAULT 'SUPPORT';
