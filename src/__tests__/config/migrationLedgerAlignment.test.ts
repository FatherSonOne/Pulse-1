import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// PR-149 (decided 2026-12-17: archive the 3 unapplied drops, rename the 76
// drifted files to their ledger versions so `supabase db push` is safe).
const dir = resolve(__dirname, '../../../supabase/migrations');

const LEDGER_NAMED = [
  '20260504205508_bot_messages_nullable_e2ee.sql',
  '20260504212308_drop_chat_messages_ephemeral_fk.sql',
  '20260514161322_geofence_events.sql',
  '20260514161051_fix_workspace_invites_rls_self_reference.sql',
  '20260514161744_workspace_members_owner_hardening.sql',
  '20260514162053_fix_owner_id_protection_and_transfer_reorder.sql',
  '20260514162832_fix_owner_id_trigger_null_semantics.sql',
  '20260514165617_billing_drift_log.sql',
  '20260515030850_billing_server_side_cap_enforcement.sql',
  '20260515033615_codify_bootstrap_workspace.sql',
  '20260505015507_archive_source_id_text.sql',
  '20260505013810_ecosystem_failure_alerts.sql',
  '20260509032014_fix_enriched_workspace_members_email_cast.sql',
  '20260520222724_phase_d_contact_type_column.sql',
  '20260520223151_phase_d_contacts_unique_external_id.sql',
  '20260515194354_permissions_catalog_substrate.sql',
  '20260516022300_permissions_label_description_split.sql',
  '20260516031639_user_has_permission_resolver.sql',
  '20260516035007_workspace_groups_rls_to_user_has_permission.sql',
  '20260516035943_workspace_integrations_rls_to_user_has_permission.sql',
  '20260516182125_workspace_members_rls_to_user_has_permission.sql',
  '20260516184614_workspaces_update_rls_to_user_has_permission.sql',
  '20260516213247_workspace_audit_log_rls_to_user_has_permission.sql',
  '20260516213442_workspace_avatars_storage_rls_to_user_has_permission.sql',
  '20260516213816_billing_select_rls_to_user_has_permission.sql',
  '20260516214127_places_rls_to_user_has_permission.sql',
  '20260516214349_workspace_invites_rls_to_user_has_permission.sql',
  '20260517025913_permissions_group_grants.sql',
  '20260517032840_permissions_retire_wm_helpers.sql',
  '20260522043709_discover_pulse_users.sql',
  '20260522052800_discover_pulse_users_display_name_fallback.sql',
  '20260522161343_fix_discover_pulse_users_join_pulse_users_table.sql',
  '20260518212003_add_decided_at_to_decisions.sql',
  '20260520181913_phase_b_archive_column.sql',
  '20260602051601_phase_b_workspace_contacts.sql',
  '20260602051613_phase_b_saved_filters.sql',
  '20260602161950_phase_c_contact_cards.sql',
  '20260602162048_phase_c_decline_state.sql',
  '20260531065639_fix_delete_user_account_fk_order.sql',
  '20260531211516_pulse_solo_tier.sql',
  '20260601190218_fix_get_message_metrics_timestamp_model.sql',
  '20260601191607_fix_retention_increment_rpcs_live_columns.sql',
  '20260601223934_confidential_emails.sql',
  '20260602011328_email_filters.sql',
  '20260602210345_user_google_tokens.sql',
  '20260603174150_user_gmail_tokens.sql',
  '20260606155758_slack_messages_grounding_p0.sql',
  '20260608154320_slack_channels_grounding_p1_schema.sql',
  '20260608160010_slack_channels_grounding_p2_ingest_rpcs.sql',
  '20260609002708_slack_channels_grounding_p5_realtime.sql',
  '20260613061029_push_on_pulse_message.sql',
  '20260613212751_email_watch_state.sql',
  '20260615003359_add_quick_vox_transcript_analysis.sql',
  '20260615005031_relay_realtime_publication.sql',
  '20260615005039_quick_vox_receipts_rpc.sql',
  '20260615035621_relay_triage_dismissals.sql',
  '20260616015217_map_horizon_p7_realtime_rls.sql',
  '20260616042154_summit_metering_dedup.sql',
  '20260616043224_summit_metering_dedup_lockdown.sql',
  '20260616212520_pulse_video_rooms_owner_only_reads.sql',
  '20260617035447_decisions_tasks_rls_team_fix.sql',
  '20260617041430_notify_decision_voters.sql',
  '20260617043452_unify_decision_task_link_key.sql',
  '20260617045648_extracted_tasks_tags.sql',
  '20260617051814_extracted_tasks_recurrence.sql',
  '20260617151406_decisions_scoring_matrix.sql',
  '20260617161313_decision_templates_personal.sql',
  '20260617175715_increment_decision_template_usage_rpc.sql',
  '20260618003713_calendar_booking_confirm_rpc.sql',
  '20260618005535_event_rsvp_realtime.sql',
  '20260618053905_meeting_breakout_rooms.sql',
  '20260701131641_user_passkeys.sql',
  '20260703224247_relay_channel_state.sql',
  '20260703231429_relay_broadcast_audience_rpcs.sql',
  '20260704024814_br5_current_pulse_user_id_helper.sql',
  '20260704024958_br5_radio_rls_to_canonical_pulse_id.sql',
];

const ARCHIVED_DROPS = [
  '20260517000001_drop_contact_location_columns.sql',
  '20260517000002_drop_ecosystem_inbound_diagnostics.sql',
  '20260520000000_drop_test_matrix_results.sql',
];

describe('PR-149 migrations match the live ledger', () => {
  it('has all 76 files under their ledger versions', () => {
    expect(LEDGER_NAMED).toHaveLength(76);
    expect(LEDGER_NAMED.filter((f) => !existsSync(resolve(dir, f)))).toEqual([]);
  });

  it('keeps the unapplied drops out of the top level (db push ignores _archive)', () => {
    for (const f of ARCHIVED_DROPS) {
      expect(existsSync(resolve(dir, f))).toBe(false);
      expect(existsSync(resolve(dir, '_archive', f))).toBe(true);
    }
  });
});
