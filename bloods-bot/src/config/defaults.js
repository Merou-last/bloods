/**
 * Everything here is a DEFAULT. Role names/colors, texts, limits and groups can be changed
 * at runtime from  #bloods-setup -> Settings  (stored per server in MongoDB).
 * Nothing here contains Discord IDs - IDs are discovered/created during setup.
 */
const { PermissionFlagsBits: P } = require('discord.js');

const DEFAULT_BRAND_COLOR = '#C8102E';

// Membership roles (one per group). Colors are DEFAULTS, not official lore.
const GROUPS = [
  { key: 'bloods', name: 'Bloods', color: '#C8102E' },
  { key: 'blue_line_street', name: 'Blue Line Street', color: '#1F4E79' },
  { key: 'peaky_blinders', name: 'Peaky Blinders', color: '#252525' },
  { key: 'colombian_mafia', name: 'Colombian Mafia', color: '#C9A227' },
  { key: 'the_families', name: 'The Families', color: '#228B22' },
  { key: 'calavera', name: 'Calavera', color: '#D8C8A8' },
  { key: 'crips', name: 'Crips', color: '#1677C8' },
  { key: 'shank_street', name: 'Shank Street', color: '#607D8B' },
  { key: 'ballas', name: 'Ballas', color: '#7B2CBF' },
  { key: 'los_santos_vagos', name: 'Los Santos Vagos', color: '#F2C500' },
  { key: 'varrios_los_aztecas', name: 'Varrios Los Aztecas', color: '#40C9C6' },
  { key: 'marabunta_grande', name: 'Marabunta Grande', color: '#2878B5' },
  { key: 'vipers', name: 'Vipers', color: '#168A5B' },
];

// Internal hierarchy of Blue Line Street only (highest first = created first)
const BLS_RANKS = [
  { key: 'bls_boss', name: 'BLS Boss', color: '#163A5C', hoist: true },
  { key: 'bls_underboss', name: 'BLS Underboss', color: '#1B4670', hoist: true },
  { key: 'bls_capo', name: 'BLS Capo', color: '#2A6CA8', hoist: true },
  { key: 'bls_member', name: 'BLS Member', color: '#4A89C0', hoist: false },
];

// Staff roles - no Administrator permission. Only the minimum moderation permissions.
const STAFF_ROLES = [
  { key: 'admin', name: 'Admin', color: '#B71C1C', hoist: true, perms: [P.ManageMessages, P.MoveMembers, P.MuteMembers] },
  { key: 'manager', name: 'Manager', color: '#E67E22', hoist: true, perms: [P.ManageMessages, P.MoveMembers] },
  { key: 'staff', name: 'Staff', color: '#F1C40F', hoist: true, perms: [P.MoveMembers, P.MuteMembers] },
  { key: 'ops_officer', name: 'Ops Officer', color: '#546E7A', hoist: false, perms: [] },
];

const BASE_ROLES = [
  { key: 'friends', name: 'Friends', color: '#B0BEC5', hoist: false, perms: [] },
  { key: 'new_member', name: 'Newcomer', color: '#99AAB5', hoist: false, perms: [] },
];

// Which role keys may do what. The server owner is always allowed.
const AUTH = {
  roleReview: ['admin', 'manager'],
  absenceReview: ['admin', 'manager'],
  ticketStaff: ['admin', 'manager', 'staff'],
  dutyStats: ['admin', 'manager', 'staff'],
  ops: ['admin', 'manager', 'ops_officer', 'bls_boss', 'bls_underboss', 'bls_capo'], // create reports + browse
  opsEdit: ['admin', 'manager'], // edit reports, add sites
  radio: ['admin', 'manager'],
  punish: ['admin'],
};

const TEXTS = {
  welcomeTitle: 'Welcome to {server}!',
  welcomeDescription:
    'Hey {user}, welcome to **{server}**! You are member **#{count}**.\n' +
    'أهلاً بك {user} في **{server}**، أنت العضو رقم **#{count}**.\n\n' +
    '📜 Read the rules in {rules}\n🩸 Want to join a group? Go to {askRole}\n🎫 Need help? Open a ticket in {tickets}',
  rules:
    '**1.** Respect every member and staff.\n**2.** No cheating, exploiting or bug abuse.\n' +
    '**3.** Follow roleplay rules: no metagaming, powergaming or fail RP.\n' +
    '**4.** No spam, advertising or NSFW content.\n**5.** Staff decisions are final - use a ticket to appeal.\n\n' +
    '*Staff: edit this text from Setup → Settings → Edit Rules.*',
};

const SETTINGS = {
  maxOpenTickets: 2, pingStaffOnSupport: true,
  welcomeImage: 'ar', // 'ar' = Arabic+English logo, 'en' = English logo, 'off' = no image
  eventRoomLimit: 5, // Event rooms: hard cap on members
  duoRoomLimit: 2, // Duo rooms: fixed size
  musicEnabled: true, musicMaxQueue: 25, musicMaxMinutes: 60, musicVolume: 40, // YouTube music player
};

/**
 * Temporary voice room types. Each has its own "creator" voice channel (key in STRUCTURE).
 * limit:   starting member limit (0 = unlimited).  max: highest limit the owner may set (0 = no cap).
 * fixed:   the owner cannot change the limit at all.
 */
const VOICE_ROOM_TYPES = {
  standard: { creator: 'voice_creator', emoji: '🎙', label: 'Voice Room', name: "{name}'s Room", limit: 0, max: 99, fixed: false },
  event: { creator: 'voice_event_creator', emoji: '🎪', label: 'Event Room', name: "{name}'s Event", limit: 'eventRoomLimit', max: 'eventRoomLimit', fixed: false },
  duo: { creator: 'voice_duo_creator', emoji: '💞', label: 'Duo Room', name: "{name}'s Duo", limit: 'duoRoomLimit', max: 'duoRoomLimit', fixed: true },
};
const DEFAULT_OPS_SITES = [
  { key: 'fleeca_lab', name: 'Fleeca Lab' },
  { key: 'central', name: 'Central' },
];

/**
 * Server layout. access: public | members | staff | manager | admin | group:<key> | support-wait | creator
 * write:false => read-only (only roles in `writers`, default ["admin"], and the bot can post).
 */
const STRUCTURE = [
  { key: 'info', name: '━━━ 📌 INFO ━━━', access: 'public', channels: [
    { key: 'welcome', name: '👋┃welcome', type: 'text', access: 'public', write: false, topic: 'New members arrive here.' },
    { key: 'rules', name: '📜┃rules', type: 'text', access: 'public', write: false, topic: 'Server rules.' },
    { key: 'announcements', name: '📢┃bloods-announcements', type: 'text', access: 'public', write: false, writers: ['admin', 'manager', 'staff'], topic: 'Official announcements (staff only).' },
  ] },
  { key: 'community', name: '━━━ 💬 COMMUNITY ━━━', access: 'public', channels: [
    { key: 'general_chat', name: '💬┃general-chat', type: 'text', access: 'public', write: true, topic: 'General chat.' },
    { key: 'pictures', name: '📸┃pictures', type: 'text', access: 'public', write: true, topic: 'Screenshots and photography.' },
    { key: 'videos', name: '🎬┃videos', type: 'text', access: 'public', write: true, topic: 'Videos.' },
    { key: 'highlights', name: '🔥┃highlights', type: 'text', access: 'public', write: true, topic: 'Best moments.' },
    { key: 'music', name: '🎵┃music', type: 'text', access: 'public', write: false, topic: 'Play YouTube music in your voice channel.' },
  ] },
  { key: 'support', name: '━━━ 🎫 SUPPORT ━━━', access: 'public', channels: [
    { key: 'create_ticket', name: '🎫┃create-ticket', type: 'text', access: 'public', write: false, topic: 'Open a support ticket.' },
    { key: 'ask_for_role', name: '🩸┃ask-for-role', type: 'text', access: 'public', write: false, topic: 'Request to join a group.' },
  ] },
  { key: 'tickets', name: '━━━ 📂 TICKETS ━━━', access: 'staff', channels: [] },
  { key: 'voice', name: '━━━ 🔊 VOICE ━━━', access: 'public', channels: [
    { key: 'voice_general_1', name: '🔊 General Voice 1', type: 'voice', access: 'public' },
    { key: 'voice_general_2', name: '🔊 General Voice 2', type: 'voice', access: 'public' },
    { key: 'voice_support_1', name: '🎧 Support Waiting 1', type: 'voice', access: 'support-wait' },
    { key: 'voice_support_2', name: '🎧 Support Waiting 2', type: 'voice', access: 'support-wait' },
    { key: 'voice_creator', name: '➕ Voice Creator', type: 'voice', access: 'creator' },
    { key: 'voice_event_creator', name: '🎪 Create Event Room (5)', type: 'voice', access: 'members' },
    { key: 'voice_duo_creator', name: '💞 Create Duo Room (2)', type: 'voice', access: 'creator' },
  ] },
  { key: 'members', name: '━━━ 🩸 MEMBERS ━━━', access: 'members', channels: [
    { key: 'duty', name: '🕑┃duty', type: 'text', access: 'members', write: false, topic: 'On Duty / Off Duty.' },
    { key: 'absence', name: '🌴┃absence', type: 'text', access: 'members', write: false, topic: 'Absence and vacation requests.' },
  ] },
  { key: 'operations', name: '━━━ 🎯 OPERATIONS ━━━', access: 'members', channels: [
    { key: 'ops_report', name: '🎯┃ops-report', type: 'text', access: 'members', write: false, topic: 'Submit and browse operation / fight reports.' },
    { key: 'ops_feed', name: '📊┃ops-feed', type: 'text', access: 'members', write: false, topic: 'Published operation reports.' },
  ] },
  { key: 'groups', name: '━━━ 🏴 GROUPS ━━━', access: 'members', channels: [] },
  { key: 'staff', name: '━━━ 🛡 STAFF ━━━', access: 'staff', channels: [
    { key: 'role_requests', name: '📥┃role-requests', type: 'text', access: 'manager', write: false, topic: 'Join / role requests.' },
    { key: 'absence_requests', name: '📅┃absence-requests', type: 'text', access: 'manager', write: false, topic: 'Absence and vacation approvals.' },
    { key: 'ticket_logs', name: '🧾┃ticket-logs', type: 'text', access: 'staff', write: false, topic: 'Closed ticket logs and transcripts.' },
    { key: 'duty_logs', name: '🕒┃duty-logs', type: 'text', access: 'staff', write: false, topic: 'Duty start / end log.' },
    { key: 'support_alerts', name: '🔔┃support-alerts', type: 'text', access: 'staff', write: false, topic: 'Members waiting in support voice.' },
    { key: 'radio_admin', name: '📻┃radio-admin', type: 'text', access: 'manager', write: false, topic: 'Publish radio information.' },
    { key: 'punishments', name: '🔨┃punishments', type: 'text', access: 'admin', write: false, topic: 'Warns and RP death records.' },
    { key: 'punishment_log', name: '📕┃punishment-log', type: 'text', access: 'admin', write: false, topic: 'Punishment audit log.' },
  ] },
];

module.exports = {
  DEFAULT_BRAND_COLOR, GROUPS, BLS_RANKS, STAFF_ROLES, BASE_ROLES, AUTH, TEXTS, SETTINGS, DEFAULT_OPS_SITES, STRUCTURE, VOICE_ROOM_TYPES,
};
