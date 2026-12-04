/**
 * E2E Seed & Cleanup Helper (REST API)
 *
 * Called by global-setup and global-teardown.
 * Ensures per-run readiness without modifying permanent seed data.
 *
 * Chat assignment strategy:
 * - Bob (e2e-user-2): static, never modified by tests (global setup only tops up its
 *   baseline when other traffic has pushed it off the first page — see ensureBobChatBaseline)
 * - Design Team (e2e-group-1): static, >30 msgs for pagination
 * - Strategy (e2e-group-35): mutable, used for send/edit/delete/thread tests
 */

/**
 * REST API base URL. Read lazily so dotenv values are picked up regardless of
 * import ordering.
 */
function apiBase(): string {
  const appId = process.env.COMETCHAT_APP_ID ?? '';
  const region = process.env.COMETCHAT_REGION ?? 'us';
  return `https://${appId}.api-${region}.cometchat.io/v3`;
}

function apiHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    apikey: process.env.COMETCHAT_API_KEY ?? '',
    appid: process.env.COMETCHAT_APP_ID ?? '',
  };
}

export const PRIMARY_USER = 'e2e-user-1';
export const SECONDARY_USER = 'e2e-user-2';
export const STRATEGY_GROUP = 'e2e-group-35';

async function apiCall(method: string, path: string, body?: object): Promise<any> {
  const res = await fetch(`${apiBase()}${path}`, {
    method,
    headers: apiHeaders(),
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json().catch(() => null);
}

// ─── Agentic Group Chat ──────────────────────────────────────────

/** Display names for the agentic test groups (used to open them from the UI). */
export const AGENTIC_GROUP_1_NAME = 'AI Solo E2E';
export const AGENTIC_GROUP_2_NAME = 'AI Squad E2E';

/** Human members of the agentic groups (auto-created if missing). */
const AGENTIC_HUMAN_USERS: { uid: string; name: string }[] = [
  { uid: 'e2e-user-1', name: 'Alice Johnson' },
  { uid: 'e2e-user-3', name: 'Charlie Brown' },
  { uid: 'e2e-user-4', name: 'Diana Prince' },
];

export interface AgenticConfig {
  /** Whether agent UIDs are configured — when false, agentic-group tests skip. */
  enabled: boolean;
  agent1Uid: string;
  agent2Uid: string;
  /** Effective group ids (env value, or deterministic fallback when env is blank). */
  group1Id: string;
  group2Id: string;
  group1Name: string;
  group2Name: string;
  /** UID the agentic-group tests log in as (a human member of both groups). */
  loginUid: string;
  humanUids: string[];
}

/**
 * Resolve agentic-group config from the environment.
 *
 * Read lazily (not at module load) so it picks up dotenv values regardless of
 * import ordering. Group ids fall back to deterministic guids when unset, so the
 * suite is idempotent before you paste the real ids into .env.e2e.
 */
export function getAgenticConfig(): AgenticConfig {
  const agent1Uid = process.env.GROUP_AGENT_1_UID?.trim() ?? '';
  const agent2Uid = process.env.GROUP_AGENT_2_UID?.trim() ?? '';
  return {
    enabled: Boolean(agent1Uid && agent2Uid),
    agent1Uid,
    agent2Uid,
    group1Id: process.env.AGENTIC_GROUP_1_ID?.trim() || 'e2e-agentic-group-1',
    group2Id: process.env.AGENTIC_GROUP_2_ID?.trim() || 'e2e-agentic-group-2',
    group1Name: AGENTIC_GROUP_1_NAME,
    group2Name: AGENTIC_GROUP_2_NAME,
    loginUid: AGENTIC_HUMAN_USERS[0].uid,
    humanUids: AGENTIC_HUMAN_USERS.map(u => u.uid),
  };
}

async function ensureUser(uid: string, name: string): Promise<void> {
  const res = await fetch(`${apiBase()}/users/${uid}`, { headers: apiHeaders() });
  if (res.ok) return;
  await apiCall('POST', '/users', { uid, name });
}

async function groupExists(guid: string): Promise<boolean> {
  const res = await fetch(`${apiBase()}/groups/${guid}`, { headers: apiHeaders() });
  return res.ok;
}

async function ensureGroup(guid: string, name: string, owner: string): Promise<boolean> {
  if (await groupExists(guid)) return false;
  await apiCall('POST', '/groups', { guid, name, type: 'public', owner });
  return true;
}

async function addGroupMembers(guid: string, uids: string[]): Promise<void> {
  // Adding an existing member is a no-op on the backend — safe to call every run.
  await apiCall('POST', `/groups/${guid}/members`, { participants: uids });
}

/**
 * Ensure the two agentic test groups exist with the right members.
 *
 * Group 1 (solo):  1 human + 1 agent — agent replies without an @mention.
 * Group 2 (squad): 3 humans + 2 agents — agent replies only when @mentioned.
 *
 * No-op (with a heads-up log) when the agent UIDs aren't configured.
 */
export async function ensureAgenticGroups(): Promise<void> {
  const cfg = getAgenticConfig();
  if (!cfg.enabled) {
    console.log(
      '[seed] GROUP_AGENT_1_UID / GROUP_AGENT_2_UID not set — skipping agentic group setup. Agentic-group tests will be skipped.'
    );
    return;
  }

  // Human members + owner must exist before group creation / membership.
  for (const u of AGENTIC_HUMAN_USERS) {
    await ensureUser(u.uid, u.name);
  }
  const owner = cfg.humanUids[0];

  // Group 1 — solo (1 human + 1 agent)
  const created1 = await ensureGroup(cfg.group1Id, cfg.group1Name, owner);
  await addGroupMembers(cfg.group1Id, [cfg.humanUids[0], cfg.agent1Uid]);
  console.log(
    `[seed] Agentic group 1 "${cfg.group1Name}" (${cfg.group1Id}): ${created1 ? 'created' : 'reused'}`
  );

  // Group 2 — squad (3 humans + 2 agents)
  const created2 = await ensureGroup(cfg.group2Id, cfg.group2Name, owner);
  await addGroupMembers(cfg.group2Id, [...cfg.humanUids, cfg.agent1Uid, cfg.agent2Uid]);
  console.log(
    `[seed] Agentic group 2 "${cfg.group2Name}" (${cfg.group2Id}): ${created2 ? 'created' : 'reused'}`
  );

  // Nudge the user to pin the ids in .env.e2e so later runs don't rely on the fallback.
  if (!process.env.AGENTIC_GROUP_1_ID?.trim()) {
    console.log(`   ↳ Add to .env.e2e:  AGENTIC_GROUP_1_ID=${cfg.group1Id}`);
  }
  if (!process.env.AGENTIC_GROUP_2_ID?.trim()) {
    console.log(`   ↳ Add to .env.e2e:  AGENTIC_GROUP_2_ID=${cfg.group2Id}`);
  }
}

/**
 * Seed test data before the suite.
 *
 * - Verifies primary user exists
 * - Verifies it owns the baseline groups the specs depend on (verifyBaselineGroupOwners)
 * - Sends a message to Strategy group to bring it to top of conversations list
 * - Tops up the Bob chat baseline if it has fallen off the first page (ensureBobChatBaseline)
 */
export async function seedTestData(): Promise<void> {
  // Verify primary user exists
  const res = await fetch(`${apiBase()}/users/${PRIMARY_USER}`, { headers: apiHeaders() });
  if (!res.ok) {
    throw new Error(
      `Primary test user "${PRIMARY_USER}" not found. Run "npm run e2e:seed" first to create baseline data.`
    );
  }
  console.log(`[seed] Primary user verified: ${PRIMARY_USER}`);

  await verifyBaselineGroupOwners();

  // Send a message to Strategy group to bring it to top of conversations
  const strategyRes = await fetch(`${apiBase()}/messages`, {
    method: 'POST',
    headers: { ...apiHeaders(), onBehalfOf: PRIMARY_USER },
    body: JSON.stringify({
      receiver: STRATEGY_GROUP,
      receiverType: 'group',
      category: 'message',
      type: 'text',
      data: { text: `E2E session started [${Date.now()}]` },
    }),
  });
  console.log(`[seed] Strategy group message: ${strategyRes.ok ? 'OK' : 'FAILED'}`);

  await ensureBobChatBaseline();
}

/**
 * Baseline groups the specs need the primary user to own: Design Team (group details), the
 * private Engineering group (its conversation, pinned and saved messages, the private-group
 * badge) and Strategy (member roles and menus).
 */
const OWNED_BASELINE_GROUPS = ['e2e-group-1', 'e2e-group-2', STRATEGY_GROUP];

/**
 * Stop before any test when the baseline groups are not owned by the primary user.
 *
 * Without this, a group that lost its owner (or was recreated without one) fails about a dozen
 * specs with errors that don't point here: missing controls, "not a member", too few
 * conversations. The seed script repairs the ownership.
 */
async function verifyBaselineGroupOwners(): Promise<void> {
  const problems: string[] = [];
  for (const guid of OWNED_BASELINE_GROUPS) {
    const res = await fetch(`${apiBase()}/groups/${guid}`, { headers: apiHeaders() });
    if (!res.ok) {
      problems.push(`${guid} could not be read (HTTP ${res.status})`);
      continue;
    }
    const owner = ((await res.json()) as { data?: { owner?: string } }).data?.owner;
    if (owner !== PRIMARY_USER) problems.push(`${guid} is owned by "${owner ?? 'nobody'}"`);
  }
  if (problems.length > 0) {
    throw new Error(
      `Baseline groups must be owned by "${PRIMARY_USER}": ${problems.join('; ')}. ` +
        'Run "npm run e2e:seed" to repair them.'
    );
  }
  console.log(`[seed] Baseline group owners verified: ${OWNED_BASELINE_GROUPS.join(', ')}`);
}

/** Messages the chat loads first; the Bob chat specs only see this page. */
const FIRST_PAGE = 30;
/** Text messages each side must have on that page (the specs assume 2 incoming + 2 outgoing). */
const BASELINE_PER_SIDE = 2;

/**
 * Keep the Bob chat's baseline on its first page.
 *
 * The Bob chat specs read the latest page and need Alice's and Bob's own text messages on it.
 * Anything else that lands in the chat (call records, stray sends) pushes the baseline back; once
 * it is off the first page those specs fail with no outgoing or incoming bubble to act on. This
 * only adds: when a side is short on the first page, it sends that side's missing baseline
 * messages again. Nothing is deleted.
 */
async function ensureBobChatBaseline(): Promise<void> {
  const res = await fetch(`${apiBase()}/users/${SECONDARY_USER}/messages?limit=${FIRST_PAGE}`, {
    headers: { ...apiHeaders(), onBehalfOf: PRIMARY_USER },
  });
  if (!res.ok) {
    console.log(`[seed] Bob chat baseline: could not read the chat (HTTP ${res.status}), left as is`);
    return;
  }
  const page = ((await res.json()) as { data?: BaselineMessage[] }).data ?? [];
  const texts = page.filter(m => m.category === 'message' && m.type === 'text' && !m.deletedAt);
  const missing: Record<string, number> = {
    [SECONDARY_USER]: BASELINE_PER_SIDE - texts.filter(m => m.sender === SECONDARY_USER).length,
    [PRIMARY_USER]: BASELINE_PER_SIDE - texts.filter(m => m.sender === PRIMARY_USER).length,
  };
  if (missing[SECONDARY_USER] <= 0 && missing[PRIMARY_USER] <= 0) {
    console.log('[seed] Bob chat baseline: OK');
    return;
  }

  // Incoming first, then outgoing, so the chat ends on Alice's own messages as it was seeded.
  for (const [from, to] of [
    [SECONDARY_USER, PRIMARY_USER],
    [PRIMARY_USER, SECONDARY_USER],
  ]) {
    for (let i = 0; i < missing[from]; i++) {
      const sent = await fetch(`${apiBase()}/messages`, {
        method: 'POST',
        headers: { ...apiHeaders(), onBehalfOf: from },
        body: JSON.stringify({
          receiver: to,
          receiverType: 'user',
          category: 'message',
          type: 'text',
          data: { text: from === PRIMARY_USER ? `Hi Bob, baseline message ${i + 1}` : `Hi Alice, baseline message ${i + 1}` },
        }),
      });
      if (!sent.ok) throw new Error(`[seed] Bob chat baseline: sending as ${from} failed (HTTP ${sent.status})`);
    }
  }
  console.log(
    `[seed] Bob chat baseline: restored (${Math.max(missing[SECONDARY_USER], 0)} incoming, ` +
      `${Math.max(missing[PRIMARY_USER], 0)} outgoing re-sent)`
  );
}

interface BaselineMessage {
  sender: string;
  category: string;
  type: string;
  deletedAt?: number;
}

/**
 * Clean up ephemeral test data after the suite.
 * The permanent baseline data (users, groups, Bob chat) is left intact.
 */
export async function cleanupTestData(): Promise<void> {
  console.log('[teardown] Nothing to clean yet.');
}
