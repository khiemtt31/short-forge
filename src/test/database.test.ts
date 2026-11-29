import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import {
  createEpisode,
  MAX_PRODUCTION_BRIEF_LENGTH,
  workspaceSchema,
} from "@/lib/domain";
import { createWorkspace } from "@/lib/seed";

// Executes the actual migration and PL/pgSQL in PostgreSQL WASM. Auth/Storage
// schemas below model their SQL contract; hosted Supabase remains a separate check.
let db: PGlite;
const ownerId = "50000000-0000-4000-8000-000000000001";
const otherId = "50000000-0000-4000-8000-000000000002";
const approvedId = "50000000-0000-4000-8000-000000000003";
const ownerEmail = "owner@example.org";
const approvedEmail = "approved@example.org";
const resource = "https://studio.example.org/api/mcp";
const state = createWorkspace();
const episode = createEpisode("SQL acceptance episode");
state.episodes = [episode];

async function actor<T>(
  role: "authenticated" | "service_role" | "anon" | "supabase_auth_admin",
  claims: Record<string, unknown>,
  callback: () => Promise<T>,
): Promise<T> {
  await db.exec(`set role ${role}`);
  await db.query("select set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({ role, ...claims }),
  ]);
  try {
    return await callback();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claims','{}',false)");
  }
}
const asOwner = <T>(callback: () => Promise<T>) =>
  actor("authenticated", { sub: ownerId, email: ownerEmail }, callback);
const asApproved = <T>(callback: () => Promise<T>) =>
  actor("authenticated", { sub: approvedId, email: approvedEmail }, callback);
const asAdmin = <T>(callback: () => Promise<T>) =>
  actor("service_role", {}, callback);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon noinherit; create role authenticated noinherit;
    create role service_role noinherit bypassrls; create role supabase_auth_admin noinherit;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select auth.jwt()->>'role' $$;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb);
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name,'/') $$;
    grant usage on schema public,auth,storage to anon,authenticated,service_role,supabase_auth_admin;
    grant select,insert,delete on storage.objects to authenticated;
  `);
  const migration = await readFile(
    new URL(
      "../../supabase/migrations/202611070001_initial.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await db.exec(migration);
  await db.exec(
    await readFile(
      new URL(
        "../../supabase/migrations/202611070002_companion_uploads.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await db.exec(
    await readFile(
      new URL(
        "../../supabase/migrations/202611140001_videlity_video_formats.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await db.exec(
    await readFile(
      new URL(
        "../../supabase/migrations/202611150001_approved_google_accounts.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await db.exec(
    await readFile(
      new URL(
        "../../supabase/migrations/202611270001_phase2_hardening_and_v2_schema.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await db.query(
    "insert into auth.users(id,email,email_confirmed_at) values ($1,$2,now()),($3,'other@example.org',now()),($4,$5,now())",
    [ownerId, ownerEmail, otherId, approvedId, approvedEmail],
  );
}, 30000);
afterAll(async () => {
  await db?.close();
});

describe("actual PostgreSQL migration, owner isolation and production atomicity", () => {
  it("fails closed before owner configuration exists", async () => {
    await expect(
      asOwner(() =>
        db.query("select * from public.initialize_workspace($1,$2)", [
          ownerId,
          state,
        ]),
      ),
    ).rejects.toThrow("FORBIDDEN");
    await db.query(
      "insert into public.shortforge_auth_config(id,owner_email,companion_resource) values(true,$1,$2)",
      [`${ownerEmail},${approvedEmail}`, resource],
    );
  });
  it("initializes once and never replaces an existing workspace on retry", async () => {
    const initialized = await asOwner(() =>
      db.query<{ revision: number; data: typeof state }>(
        "select * from public.initialize_workspace($1,$2)",
        [ownerId, state],
      ),
    );
    expect(initialized.rows[0].revision).toBe(0);
    const retried = await asOwner(() =>
      db.query<{ data: typeof state }>(
        "select * from public.initialize_workspace($1,$2)",
        [ownerId, { ...state, episodes: [] }],
      ),
    );
    expect(retried.rows[0].data.episodes).toHaveLength(1);
  });
  it("allows each approved account to initialize only its own workspace", async () => {
    const initialized = await asApproved(() =>
      db.query<{ user_id: string }>(
        "select * from public.initialize_workspace($1,$2)",
        [approvedId, state],
      ),
    );
    expect(initialized.rows[0].user_id).toBe(approvedId);
    await expect(
      actor("authenticated", { sub: otherId, email: "other@example.org" }, () =>
        db.query("select * from public.initialize_workspace($1,$2)", [
          otherId,
          state,
        ]),
      ),
    ).rejects.toThrow("FORBIDDEN");
  });
  it("rejects other accounts, spoofed owner email, and OAuth raw table access", async () => {
    await expect(
      actor("authenticated", { sub: otherId, email: "other@example.org" }, () =>
        db.query("select * from public.initialize_workspace($1,$2)", [
          otherId,
          state,
        ]),
      ),
    ).rejects.toThrow("FORBIDDEN");
    await expect(
      actor("authenticated", { sub: otherId, email: ownerEmail }, () =>
        db.query("select * from public.initialize_workspace($1,$2)", [
          otherId,
          state,
        ]),
      ),
    ).rejects.toThrow("FORBIDDEN");
    const result = await actor(
      "authenticated",
      { sub: ownerId, email: ownerEmail, client_id: "external-client" },
      () => db.query("select * from public.workspaces"),
    );
    expect(result.rows).toHaveLength(0);
    await expect(
      actor(
        "authenticated",
        { sub: ownerId, email: ownerEmail, client_id: "external-client" },
        () =>
          db.query("select public.save_workspace($1,$2,0)", [ownerId, state]),
      ),
    ).rejects.toThrow("FORBIDDEN");
    await expect(
      asOwner(() => db.query("update public.workspaces set revision=999")),
    ).rejects.toThrow(/permission denied/i);
  });
  it("uses compare-and-swap to reject stale saves instead of losing updates", async () => {
    const saved = await asOwner(() =>
      db.query<{ revision: number }>(
        "select public.save_workspace($1,$2,0) as revision",
        [ownerId, state],
      ),
    );
    expect(saved.rows[0].revision).toBe(1);
    await expect(
      asOwner(() =>
        db.query("select public.save_workspace($1,$2,0)", [
          ownerId,
          { ...state, episodes: [] },
        ]),
      ),
    ).rejects.toThrow("WORKSPACE_CONFLICT");
  });
  it("rejects another owner's private file path in a direct RPC", async () => {
    const next = {
      ...state,
      resources: [
        {
          id: crypto.randomUUID(),
          storagePath: `${otherId}/${crypto.randomUUID()}/voice.mp3`,
        },
      ],
    };
    await expect(
      asOwner(() =>
        db.query("select public.save_workspace($1,$2,1)", [ownerId, next]),
      ),
    ).rejects.toThrow("INVALID_STORAGE_PATH");
  });
  it("allows one active run and protects its episode from deletion", async () => {
    const created = await asOwner(() =>
      db.query<{ id: string; brief: string }>(
        "select * from public.create_production_run($1,$2,'Approved immutable brief',1)",
        [ownerId, episode.id],
      ),
    );
    expect(created.rows[0].brief).toBe("Approved immutable brief");
    await expect(
      asOwner(() =>
        db.query(
          "select * from public.create_production_run($1,$2,'A duplicate',1)",
          [ownerId, episode.id],
        ),
      ),
    ).rejects.toThrow(/duplicate key/i);
    await expect(
      asOwner(() =>
        db.query("select public.save_workspace($1,$2,1)", [
          ownerId,
          { ...state, episodes: [] },
        ]),
      ),
    ).rejects.toThrow("ACTIVE_EPISODE_REMOVED");
  });
  it("keeps progress monotonic and enforces service-only callbacks", async () => {
    const selected = await db.query<{ id: string }>(
      "select id from public.production_runs limit 1",
    );
    const runId = selected.rows[0].id;
    await expect(
      asOwner(() =>
        db.query(
          "select * from public.transition_production_run($1,$2,'in_progress',40,'Rendering',null)",
          [ownerId, runId],
        ),
      ),
    ).rejects.toThrow(/permission denied/i);
    await asAdmin(() =>
      db.query(
        "select * from public.transition_production_run($1,$2,'in_progress',40,'Rendering',null)",
        [ownerId, runId],
      ),
    );
    await expect(
      asAdmin(() =>
        db.query(
          "select * from public.transition_production_run($1,$2,'in_progress',20,'Earlier stage',null)",
          [ownerId, runId],
        ),
      ),
    ).rejects.toThrow("INVALID_PROGRESS");
  });
  it("atomically cancels a job, rejects a late success, and emits only one notification", async () => {
    const selected = await db.query<{ id: string }>(
      "select id from public.production_runs limit 1",
    );
    const runId = selected.rows[0].id;
    await asOwner(() =>
      db.query("select * from public.cancel_production_run($1,$2)", [
        ownerId,
        runId,
      ]),
    );
    await asOwner(() =>
      db.query("select * from public.cancel_production_run($1,$2)", [
        ownerId,
        runId,
      ]),
    );
    const result = {
      summary: "Actual delivered output",
      outputs: [
        {
          label: "Final",
          kind: "video",
          url: "https://media.example.org/final.mp4",
        },
      ],
      notes: "",
    };
    await expect(
      asAdmin(() =>
        db.query(
          "select * from public.transition_production_run($1,$2,'completed',100,'Done',$3)",
          [ownerId, runId, result],
        ),
      ),
    ).rejects.toThrow("RUN_TERMINAL");
    const notifications = await db.query(
      "select * from public.notifications where run_id=$1",
      [runId],
    );
    expect(notifications.rows).toHaveLength(1);
  });
  it("retries after cancellation and makes identical completion callbacks idempotent", async () => {
    const created = await asOwner(() =>
      db.query<{ id: string }>(
        "select * from public.create_production_run($1,$2,'Retry immutable brief',1)",
        [ownerId, episode.id],
      ),
    );
    const runId = created.rows[0].id;
    const result = {
      summary: "Actual delivered output",
      outputs: [
        {
          label: "Final",
          kind: "video",
          url: "https://media.example.org/final.mp4",
        },
      ],
      notes: "",
    };
    await asAdmin(() =>
      db.query(
        "select * from public.transition_production_run($1,$2,'completed',100,'Done',$3)",
        [ownerId, runId, result],
      ),
    );
    await asAdmin(() =>
      db.query(
        "select * from public.transition_production_run($1,$2,'completed',100,'Done',$3)",
        [ownerId, runId, result],
      ),
    );
    await expect(
      asOwner(() =>
        db.query("select * from public.cancel_production_run($1,$2)", [
          ownerId,
          runId,
        ]),
      ),
    ).rejects.toThrow("RUN_TERMINAL");
    expect(
      (
        await db.query("select * from public.notifications where run_id=$1", [
          runId,
        ])
      ).rows,
    ).toHaveLength(1);
    const notification = await db.query<{ title: string }>(
      "select title from public.notifications where run_id=$1",
      [runId],
    );
    expect(notification.rows[0].title).toBe("Your video is ready for review");
  });
  it("restricts storage writes to the verified owner and excludes delegated OAuth", async () => {
    const path = `${ownerId}/${crypto.randomUUID()}/reference.png`;
    await asOwner(() =>
      db.query(
        "insert into storage.objects(bucket_id,name) values('shortforge-assets',$1)",
        [path],
      ),
    );
    await expect(
      actor("authenticated", { sub: otherId, email: "other@example.org" }, () =>
        db.query(
          "insert into storage.objects(bucket_id,name) values('shortforge-assets',$1)",
          [`${otherId}/file.mp4`],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
    await expect(
      actor(
        "authenticated",
        { sub: ownerId, email: ownerEmail, client_id: "external-client" },
        () =>
          db.query(
            "insert into storage.objects(bucket_id,name) values('shortforge-assets',$1)",
            [path],
          ),
      ),
    ).rejects.toThrow(/row-level security/i);
    const isolated = await actor(
      "authenticated",
      { sub: otherId, email: "other@example.org" },
      () => db.query("select * from storage.objects"),
    );
    expect(isolated.rows).toHaveLength(0);
  });
  it("issues resource-bound OAuth audiences while leaving owner browser tokens unchanged", async () => {
    const claims = {
      sub: ownerId,
      email: ownerEmail,
      aud: "authenticated",
      client_id: "external-client",
    };
    const hooked = await actor("supabase_auth_admin", {}, () =>
      db.query<{ event: { claims: { aud: string[] } } }>(
        "select public.custom_access_token_hook($1) as event",
        [{ claims }],
      ),
    );
    expect(hooked.rows[0].event.claims.aud).toEqual([
      "authenticated",
      resource,
    ]);
    const normal = { sub: ownerId, aud: "authenticated" };
    const preserved = await actor("supabase_auth_admin", {}, () =>
      db.query<{ event: { claims: typeof normal } }>(
        "select public.custom_access_token_hook($1) as event",
        [{ claims: normal }],
      ),
    );
    expect(preserved.rows[0].event.claims).toEqual(normal);
    await expect(
      asOwner(() => db.query("select * from public.shortforge_auth_config")),
    ).rejects.toThrow(/permission denied/i);
  });

  it("binds uploads to a real owned run and makes preparation retry-safe", async () => {
    const run = (
      await db.query<{ id: string }>(
        "select id from production_runs order by created_at desc limit 1",
      )
    ).rows[0];
    const uploadId = crypto.randomUUID();
    const resourceId = crypto.randomUUID();
    const path = `${ownerId}/${crypto.randomUUID()}/final.mp4`;
    const params = [
      ownerId,
      run.id,
      uploadId,
      resourceId,
      path,
      "final.mp4",
      "video/mp4",
      128,
      "Final Short",
      "video",
    ];
    const sql =
      "select * from prepare_production_upload($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)";
    await expect(asOwner(() => db.query(sql, params))).rejects.toThrow(
      /permission denied/i,
    );
    await expect(
      asAdmin(() => db.query(sql, [otherId, ...params.slice(1)])),
    ).rejects.toThrow(/WORKSPACE_NOT_FOUND|RUN_NOT_FOUND/);
    const first = await asAdmin(() =>
      db.query<{ storage_path: string }>(sql, params),
    );
    const retried = await asAdmin(() =>
      db.query<{ storage_path: string }>(sql, [
        ...params.slice(0, 3),
        crypto.randomUUID(),
        `${ownerId}/${crypto.randomUUID()}/retry.mp4`,
        ...params.slice(5),
      ]),
    );
    expect(first.rows[0].storage_path).toBe(path);
    expect(retried.rows[0].storage_path).toBe(path);
    await expect(
      asAdmin(() =>
        db.query(sql, [...params.slice(0, 8), "Different title", "video"]),
      ),
    ).rejects.toThrow("UPLOAD_REQUEST_CONFLICT");
  });

  it("requires real matching stored bytes before archival and preserves concurrent draft changes", async () => {
    const pending = (
      await db.query<{ id: string; storage_path: string; resource_id: string }>(
        "select * from production_uploads limit 1",
      )
    ).rows[0];
    await expect(
      asAdmin(() =>
        db.query("select finalize_production_upload($1,$2)", [
          ownerId,
          pending.id,
        ]),
      ),
    ).rejects.toThrow("UPLOAD_INCOMPLETE");
    await db.query(
      "insert into storage.objects(bucket_id,name,metadata) values('shortforge-assets',$1,$2)",
      [pending.storage_path, { size: 127, mimetype: "video/mp4" }],
    );
    await expect(
      asAdmin(() =>
        db.query("select finalize_production_upload($1,$2)", [
          ownerId,
          pending.id,
        ]),
      ),
    ).rejects.toThrow("UPLOAD_METADATA_MISMATCH");
    await db.query("update storage.objects set metadata=$2 where name=$1", [
      pending.storage_path,
      { size: 128, mimetype: "video/mp4" },
    ]);
    const current = (
      await db.query<{ data: typeof state; revision: number }>(
        "select data,revision from workspaces where user_id=$1",
        [ownerId],
      )
    ).rows[0];
    current.data.channel.tagline = "A newer creator edit must survive archival";
    await asOwner(() =>
      db.query("select save_workspace($1,$2,$3)", [
        ownerId,
        current.data,
        current.revision,
      ]),
    );
    const archived = await asAdmin(() =>
      db.query<{
        result: {
          resource: { id: string };
          alreadyArchived: boolean;
          revision: number;
        };
      }>("select finalize_production_upload($1,$2) as result", [
        ownerId,
        pending.id,
      ]),
    );
    expect(archived.rows[0].result.resource.id).toBe(pending.resource_id);
    expect(archived.rows[0].result.alreadyArchived).toBe(false);
    const saved = (
      await db.query<{ data: typeof state }>(
        "select data from workspaces where user_id=$1",
        [ownerId],
      )
    ).rows[0].data;
    expect(saved.channel.tagline).toBe(
      "A newer creator edit must survive archival",
    );
    expect(
      saved.resources.filter((item) => item.id === pending.resource_id),
    ).toHaveLength(1);
    expect(saved.episodes[0].resourceIds).toContain(pending.resource_id);
    const retried = await asAdmin(() =>
      db.query<{ result: { alreadyArchived: boolean; revision: number } }>(
        "select finalize_production_upload($1,$2) as result",
        [ownerId, pending.id],
      ),
    );
    expect(retried.rows[0].result.alreadyArchived).toBe(true);
    expect(retried.rows[0].result.revision).toBe(
      archived.rows[0].result.revision,
    );
    await expect(
      asAdmin(() =>
        db.query("select discard_production_upload($1,$2)", [
          ownerId,
          pending.id,
        ]),
      ),
    ).rejects.toThrow("UPLOAD_ALREADY_ARCHIVED");
  });

  it("does not resurrect a creator-deleted archived resource on a callback retry", async () => {
    const upload = (
      await db.query<{ id: string; resource_id: string }>(
        "select * from production_uploads limit 1",
      )
    ).rows[0];
    const current = (
      await db.query<{ data: typeof state; revision: number }>(
        "select data,revision from workspaces where user_id=$1",
        [ownerId],
      )
    ).rows[0];
    current.data.resources = current.data.resources.filter(
      (item) => item.id !== upload.resource_id,
    );
    current.data.episodes[0].resourceIds = [];
    await asOwner(() =>
      db.query("select save_workspace($1,$2,$3)", [
        ownerId,
        current.data,
        current.revision,
      ]),
    );
    await expect(
      asAdmin(() =>
        db.query("select finalize_production_upload($1,$2)", [
          ownerId,
          upload.id,
        ]),
      ),
    ).rejects.toThrow("ARCHIVED_RESOURCE_REMOVED");
  });

  it("stores mixed-format v1 documents and preserves legacy Shorts without rewriting creator data", async () => {
    const current = (
      await db.query<{ data: typeof state; revision: number }>(
        "select data,revision from workspaces where user_id=$1",
        [ownerId],
      )
    ).rows[0];
    const legacy = JSON.parse(JSON.stringify(episode)) as Record<string, unknown>;
    delete legacy.format;
    delete (legacy.dreamina as Record<string, unknown>).segments;
    legacy.notes = "Creator's original ShortForge notes stay unchanged.";
    const longForm = createEpisode(
      "A landscape investigation",
      undefined,
      "long_form",
    );
    longForm.dreamina.segments[0].prompt = "The creator's first scene.";
    const next = {
      ...current.data,
      episodes: [legacy, longForm],
    };
    await asOwner(() =>
      db.query("select save_workspace($1,$2,$3)", [
        ownerId,
        next,
        current.revision,
      ]),
    );
    const saved = (
      await asOwner(() =>
        db.query<{ data: unknown; revision: number }>(
          "select data,revision from workspaces where user_id=$1",
          [ownerId],
        ),
      )
    ).rows[0];
    expect(saved.data).toEqual(next);
    expect(saved.revision).toBe(current.revision + 1);
    const normalized = workspaceSchema.parse(saved.data);
    expect(normalized.schemaVersion).toBe(1);
    expect(normalized.episodes[0].format).toBe("short");
    expect(normalized.episodes[0].dreamina.segments).toEqual([]);
    expect(normalized.episodes[0].notes).toBe(legacy.notes);
    expect(normalized.episodes[1]).toEqual(longForm);
  });

  it("keeps the replaced internal transition primitive inaccessible even to service-role callers", async () => {
    await expect(
      asAdmin(() =>
        db.query(
          "select * from apply_run_transition($1,$2,'in_progress',10,'Direct call',null)",
          [ownerId, crypto.randomUUID()],
        ),
      ),
    ).rejects.toThrow(/permission denied/i);
  });

  it("bounds extended immutable production snapshots at 120000 characters", async () => {
    const current = (
      await db.query<{ revision: number }>(
        "select revision from workspaces where user_id=$1",
        [ownerId],
      )
    ).rows[0];
    const sql = "select * from create_production_run($1,$2,$3,$4)";
    for (const brief of ["", "B".repeat(MAX_PRODUCTION_BRIEF_LENGTH + 1)]) {
      await expect(
        asOwner(() =>
          db.query(sql, [ownerId, episode.id, brief, current.revision]),
        ),
      ).rejects.toThrow(/production_runs_brief_check/);
    }
    const brief = "B".repeat(MAX_PRODUCTION_BRIEF_LENGTH);
    const created = await asOwner(() =>
      db.query<{ id: string; brief: string }>(sql, [
        ownerId,
        episode.id,
        brief,
        current.revision,
      ]),
    );
    expect(created.rows[0].brief).toBe(brief);
    await asOwner(() =>
      db.query("select * from cancel_production_run($1,$2)", [
        ownerId,
        created.rows[0].id,
      ]),
    );
  });

  it("validates schema v2 workspaces, duplicate IDs, format bounds, references, and relative paths in SQL", async () => {
    const current = (
      await db.query<{ data: typeof state; revision: number }>(
        "select data,revision from workspaces where user_id=$1",
        [ownerId],
      )
    ).rows[0];

    const charId = crypto.randomUUID();
    const resId = crypto.randomUUID();
    const linkResId = crypto.randomUUID();
    const epV2 = createEpisode("Phase 2 v2 episode", undefined, "long_form");
    epV2.characterIds = [charId];
    epV2.resourceIds = [resId];
    epV2.roughCut = {
      clips: [
        {
          id: crypto.randomUUID(),
          label: "B-roll cut",
          track: "video",
          beatId: epV2.beats[0].id,
          resourceId: resId,
          localRelativePath: "shared-bins/broll/mars.mp4",
          inMs: 0,
          outMs: 4000,
          timelineStartMs: 0,
          volume: 1,
        },
      ],
      captions: [],
    };
    epV2.aiScenes = [
      {
        id: crypto.randomUUID(),
        label: "Veo Space Orbit",
        provider: "google_flow_veo",
        prompt: "Slow orbital pan around glowing ice ring.",
        referenceResourceIds: [resId],
        takes: [
          {
            id: crypto.randomUUID(),
            label: "Take 1",
            provider: "google_flow_veo",
            resourceId: resId,
            localRelativePath: `episodes/${epV2.id}/takes/orbit-take1.mp4`,
            notes: "Clean lighting",
            createdAt: new Date().toISOString(),
          },
        ],
      },
    ];

    const tplEpisode = createEpisode("Template Short", undefined, "short");
    tplEpisode.characterIds = [charId];
    tplEpisode.resourceIds = [resId];

    const v2Workspace = {
      ...current.data,
      schemaVersion: 2 as const,
      characters: [
        {
          id: charId,
          name: "Dr. Nova",
          role: "Host",
          personality: "Curious scientist",
          visualNotes: "Lab coat and goggles",
          voiceNotes: "Warm alto",
          color: "#a78bfa",
          resourceIds: [resId],
        },
      ],
      resources: [
        {
          id: resId,
          title: "Mars B-roll",
          kind: "video" as const,
          category: "other" as const,
          binCategory: "broll" as const,
          formatScope: "both" as const,
          url: "",
          storagePath: `${ownerId}/${crypto.randomUUID()}/mars.mp4`,
          localRelativePath: "shared-bins/broll/mars.mp4",
          proxyRelativePath: `episodes/${epV2.id}/proxies/mars-540p.mp4`,
          filename: "mars.mp4",
          mimeType: "video/mp4",
          size: 4096,
          notes: "Shared bin clip",
          tags: ["mars"],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: linkResId,
          title: "NASA Reference",
          kind: "link" as const,
          category: "reference" as const,
          url: "https://science.nasa.gov/",
          notes: "External source only",
          tags: ["nasa"],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      episodes: [episode, epV2],
      templates: [
        {
          id: crypto.randomUUID(),
          name: "Oops Short Template",
          description: "Standard template",
          episode: tplEpisode,
        },
      ],
    };

    const nextRev = (
      await asOwner(() =>
        db.query<{ revision: number }>(
          "select public.save_workspace($1,$2,$3) as revision",
          [ownerId, v2Workspace, current.revision],
        ),
      )
    ).rows[0].revision;
    expect(nextRev).toBe(current.revision + 1);

    const saved = (
      await asOwner(() =>
        db.query<{ data: unknown }>(
          "select data from public.workspaces where user_id=$1",
          [ownerId],
        ),
      )
    ).rows[0];
    expect(workspaceSchema.parse(saved.data).schemaVersion).toBe(2);

    const expectInvalidSave = async (mutated: unknown) => {
      await expect(
        asOwner(() =>
          db.query("select public.save_workspace($1,$2,$3)", [
            ownerId,
            mutated,
            nextRev,
          ]),
        ),
      ).rejects.toThrow("INVALID_WORKSPACE");
    };

    // Schema version bounds
    await expectInvalidSave({ ...v2Workspace, schemaVersion: 3 });
    await expectInvalidSave({ ...v2Workspace, schemaVersion: "2" });

    // Duplicate IDs across characters, resources, episodes, templates
    await expectInvalidSave({
      ...v2Workspace,
      characters: [v2Workspace.characters[0], v2Workspace.characters[0]],
    });
    await expectInvalidSave({
      ...v2Workspace,
      resources: [v2Workspace.resources[0], v2Workspace.resources[0]],
    });
    await expectInvalidSave({
      ...v2Workspace,
      episodes: [v2Workspace.episodes[0], v2Workspace.episodes[0]],
    });
    await expectInvalidSave({
      ...v2Workspace,
      templates: [v2Workspace.templates[0], v2Workspace.templates[0]],
    });

    // Episode & template-episode format, aspectRatio, and durationSeconds bounds
    await expectInvalidSave({
      ...v2Workspace,
      episodes: [{ ...epV2, format: "vertical" }],
    });
    await expectInvalidSave({
      ...v2Workspace,
      episodes: [{ ...epV2, aspectRatio: "9:16" }],
    });
    await expectInvalidSave({
      ...v2Workspace,
      episodes: [{ ...epV2, durationSeconds: 43201 }],
    });
    await expectInvalidSave({
      ...v2Workspace,
      templates: [
        {
          ...v2Workspace.templates[0],
          episode: { ...tplEpisode, durationSeconds: 181 },
        },
      ],
    });
    await expectInvalidSave({
      ...v2Workspace,
      templates: [
        {
          ...v2Workspace.templates[0],
          episode: { ...tplEpisode, aspectRatio: "16:9" },
        },
      ],
    });

    // Dangling character / resource / template / roughCut / aiScenes references
    const missingId = crypto.randomUUID();
    await expectInvalidSave({
      ...v2Workspace,
      characters: [{ ...v2Workspace.characters[0], resourceIds: [missingId] }],
    });
    await expectInvalidSave({
      ...v2Workspace,
      episodes: [{ ...epV2, characterIds: [missingId] }],
    });
    await expectInvalidSave({
      ...v2Workspace,
      episodes: [{ ...epV2, resourceIds: [missingId] }],
    });
    await expectInvalidSave({
      ...v2Workspace,
      templates: [
        {
          ...v2Workspace.templates[0],
          episode: { ...tplEpisode, characterIds: [missingId] },
        },
      ],
    });
    await expectInvalidSave({
      ...v2Workspace,
      templates: [
        {
          ...v2Workspace.templates[0],
          episode: { ...tplEpisode, resourceIds: [missingId] },
        },
      ],
    });
    await expectInvalidSave({
      ...v2Workspace,
      episodes: [
        {
          ...epV2,
          roughCut: {
            ...epV2.roughCut!,
            clips: [{ ...epV2.roughCut!.clips[0], resourceId: missingId }],
          },
        },
      ],
    });
    await expectInvalidSave({
      ...v2Workspace,
      episodes: [
        {
          ...epV2,
          aiScenes: [{ ...epV2.aiScenes![0], referenceResourceIds: [missingId] }],
        },
      ],
    });

    // Unsafe localRelativePath and proxyRelativePath rejection
    for (const badPath of [
      "/etc/passwd",
      "\\server\\share\\clip.mp4",
      "../secret.mp4",
      "shared-bins/../secret.mp4",
      "C:\\clip.mp4",
      "shared-bins/clip\nname.mp4",
    ]) {
      await expectInvalidSave({
        ...v2Workspace,
        resources: [
          { ...v2Workspace.resources[0], localRelativePath: badPath },
          v2Workspace.resources[1],
        ],
      });
      await expectInvalidSave({
        ...v2Workspace,
        resources: [
          { ...v2Workspace.resources[0], proxyRelativePath: badPath },
          v2Workspace.resources[1],
        ],
      });
    }
  });

  it("verifies completed output resourceId references an owner-archived resource with storagePath in SQL", async () => {
    const current = (
      await db.query<{ data: typeof state; revision: number }>(
        "select data,revision from workspaces where user_id=$1",
        [ownerId],
      )
    ).rows[0];
    const archivedResource = current.data.resources.find(
      (res) => Boolean((res as { storagePath?: string }).storagePath),
    )!;
    const linkOnlyResource = current.data.resources.find(
      (res) => !(res as { storagePath?: string }).storagePath,
    )!;

    const run = (
      await asOwner(() =>
        db.query<{ id: string }>(
          "select * from public.create_production_run($1,$2,'Check result resource', $3)",
          [ownerId, episode.id, current.revision],
        ),
      )
    ).rows[0];

    const missingResult = {
      summary: "Delivered video",
      outputs: [
        {
          label: "Final",
          kind: "video",
          url: "https://media.example.org/final.mp4",
          resourceId: crypto.randomUUID(),
        },
      ],
      notes: "",
    };
    await expect(
      asOwner(() =>
        db.query("select * from public.complete_production_run($1,$2,$3)", [
          ownerId,
          run.id,
          missingResult,
        ]),
      ),
    ).rejects.toMatchObject({
      code: "22023",
      message: expect.stringContaining("INVALID_RESULT_RESOURCE"),
    });

    const linkOnlyResult = {
      ...missingResult,
      outputs: [{ ...missingResult.outputs[0], resourceId: linkOnlyResource.id }],
    };
    await expect(
      asOwner(() =>
        db.query("select * from public.complete_production_run($1,$2,$3)", [
          ownerId,
          run.id,
          linkOnlyResult,
        ]),
      ),
    ).rejects.toMatchObject({
      code: "22023",
      message: expect.stringContaining("INVALID_RESULT_RESOURCE"),
    });

    for (const badResourceId of [null, ""]) {
      await expect(
        asOwner(() =>
          db.query("select * from public.complete_production_run($1,$2,$3)", [
            ownerId,
            run.id,
            {
              ...missingResult,
              outputs: [{ ...missingResult.outputs[0], resourceId: badResourceId }],
            },
          ]),
        ),
      ).rejects.toMatchObject({
        code: "22023",
        message: expect.stringContaining("INVALID_RESULT_RESOURCE"),
      });
    }

    await expect(
      asAdmin(() =>
        db.query(
          "select * from public.transition_production_run($1,$2,'completed',100,'Done',$3)",
          [ownerId, run.id, missingResult],
        ),
      ),
    ).rejects.toMatchObject({
      code: "22023",
      message: expect.stringContaining("INVALID_RESULT_RESOURCE"),
    });

    const validResult = {
      ...missingResult,
      outputs: [{ ...missingResult.outputs[0], resourceId: archivedResource.id }],
    };
    const completed = (
      await asOwner(() =>
        db.query<{ status: string }>(
          "select * from public.complete_production_run($1,$2,$3)",
          [ownerId, run.id, validResult],
        ),
      )
    ).rows[0];
    expect(completed.status).toBe("completed");
  });

  it("enforces atomic asset deletion claims against concurrent workspace re-attachment", async () => {
    const current = (
      await db.query<{ data: typeof state; revision: number }>(
        "select data,revision from workspaces where user_id=$1",
        [ownerId],
      )
    ).rows[0];
    const archivedResource = current.data.resources.find(
      (res) => Boolean((res as { storagePath?: string }).storagePath),
    )! as { id: string; storagePath: string };
    const targetPath = archivedResource.storagePath;

    // Direct table access is denied to authenticated and anon roles.
    await expect(
      asOwner(() => db.query("select * from public.asset_deletion_claims")),
    ).rejects.toThrow(/permission denied/i);

    // Other users and delegated OAuth clients cannot claim or release claims.
    await expect(
      actor("authenticated", { sub: otherId, email: "other@example.org" }, () =>
        db.query("select public.claim_asset_deletion($1,$2)", [
          ownerId,
          targetPath,
        ]),
      ),
    ).rejects.toThrow("FORBIDDEN");
    await expect(
      actor(
        "authenticated",
        { sub: ownerId, email: ownerEmail, client_id: "external-client" },
        () =>
          db.query("select public.claim_asset_deletion($1,$2)", [
            ownerId,
            targetPath,
          ]),
      ),
    ).rejects.toThrow("FORBIDDEN");

    // Claiming while still referenced in workspaces.data->'resources' fails.
    await expect(
      asOwner(() =>
        db.query("select public.claim_asset_deletion($1,$2)", [
          ownerId,
          targetPath,
        ]),
      ),
    ).rejects.toThrow("ASSET_REFERENCED");

    // Remove the resource cleanly from the workspace first.
    const withoutResource = {
      ...current.data,
      characters: current.data.characters.map((ch) => ({
        ...ch,
        resourceIds: ch.resourceIds.filter((id) => id !== archivedResource.id),
      })),
      resources: current.data.resources.filter(
        (res) => res.id !== archivedResource.id,
      ),
      episodes: current.data.episodes.map((ep) => ({
        ...ep,
        resourceIds: ep.resourceIds.filter((id) => id !== archivedResource.id),
        roughCut: undefined,
        aiScenes: undefined,
      })),
      templates: current.data.templates.map((tpl) => ({
        ...tpl,
        episode: {
          ...tpl.episode,
          resourceIds: tpl.episode.resourceIds.filter(
            (id) => id !== archivedResource.id,
          ),
        },
      })),
    };

    const revAfterRemove = (
      await asOwner(() =>
        db.query<{ revision: number }>(
          "select public.save_workspace($1,$2,$3) as revision",
          [ownerId, withoutResource, current.revision],
        ),
      )
    ).rows[0].revision;

    // Claim succeeds once unreferenced, and repeated claims remain idempotent.
    await asOwner(() =>
      db.query("select public.claim_asset_deletion($1,$2)", [
        ownerId,
        targetPath,
      ]),
    );
    await asOwner(() =>
      db.query("select public.claim_asset_deletion($1,$2)", [
        ownerId,
        targetPath,
      ]),
    );

    // Unrelated workspace saves (without the claimed path) still succeed.
    const unrelatedRev = (
      await asOwner(() =>
        db.query<{ revision: number }>(
          "select public.save_workspace($1,$2,$3) as revision",
          [
            ownerId,
            {
              ...withoutResource,
              channel: {
                ...withoutResource.channel,
                tagline: "Saved while unrelated asset deletion is claimed",
              },
            },
            revAfterRemove,
          ],
        ),
      )
    ).rows[0].revision;

    // A concurrent/subsequent save_workspace at latest revision cannot re-attach the claimed path.
    const reattachAttempt = {
      ...withoutResource,
      resources: [...withoutResource.resources, archivedResource],
    };
    await expect(
      asOwner(() =>
        db.query("select public.save_workspace($1,$2,$3)", [
          ownerId,
          reattachAttempt,
          unrelatedRev,
        ]),
      ),
    ).rejects.toThrow("ASSET_REFERENCED");

    // Releasing after a failed storage deletion allows retry or re-attach; re-attaching blocks subsequent claims.
    await asOwner(() =>
      db.query("select public.release_asset_deletion($1,$2)", [
        ownerId,
        targetPath,
      ]),
    );
    const revAfterReattach = (
      await asOwner(() =>
        db.query<{ revision: number }>(
          "select public.save_workspace($1,$2,$3) as revision",
          [ownerId, reattachAttempt, unrelatedRev],
        ),
      )
    ).rows[0].revision;
    expect(revAfterReattach).toBe(unrelatedRev + 1);

    await expect(
      asOwner(() =>
        db.query("select public.claim_asset_deletion($1,$2)", [
          ownerId,
          targetPath,
        ]),
      ),
    ).rejects.toThrow("ASSET_REFERENCED");
  });
});
