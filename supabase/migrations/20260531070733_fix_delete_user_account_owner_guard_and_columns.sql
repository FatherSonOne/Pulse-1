CREATE OR REPLACE FUNCTION public.delete_user_account(target_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    uid_text text := target_user_id::text;
BEGIN
    IF auth.uid() != target_user_id THEN
        RAISE EXCEPTION 'Not authorized to delete this account';
    END IF;

    -- Self-erasure legitimately removes the sole owner of the user's OWN
    -- workspaces; bypass the last-owner protection trigger for this txn only.
    PERFORM set_config('app.skip_last_owner_check', 'on', true);

    -- Conversations FIRST (last_message_id NO-ACTION FK -> pulse_messages)
    DELETE FROM pulse_conversations     WHERE user1_id = target_user_id OR user2_id = target_user_id;
    DELETE FROM pulse_messages          WHERE sender_id = target_user_id OR recipient_id = target_user_id;
    DELETE FROM team_vox_messages       WHERE sender_id = target_user_id;
    DELETE FROM broadcasts              WHERE author_id = target_user_id;
    DELETE FROM in_app_messages         WHERE created_by = target_user_id;

    DELETE FROM voxer_recordings        WHERE user_id = uid_text;
    DELETE FROM quick_vox_messages      WHERE sender_id = target_user_id;
    DELETE FROM quick_vox_favorites     WHERE user_id = target_user_id;
    DELETE FROM quick_vox_status        WHERE user_id = target_user_id;
    DELETE FROM vox_notes               WHERE user_id = target_user_id;
    DELETE FROM vox_drops               WHERE sender_id = target_user_id;
    DELETE FROM vox_notifications       WHERE user_id = target_user_id;

    DELETE FROM emails                  WHERE user_id = uid_text;
    DELETE FROM email_campaigns         WHERE user_id = target_user_id;
    DELETE FROM email_segments          WHERE user_id = target_user_id;

    DELETE FROM calendar_events         WHERE user_id = uid_text;
    DELETE FROM tasks                   WHERE user_id = uid_text;
    DELETE FROM event_rsvp              WHERE user_id = uid_text;
    DELETE FROM subtasks                WHERE created_by = target_user_id;
    UPDATE subtasks SET completed_by = NULL WHERE completed_by = target_user_id;
    DELETE FROM task_activity           WHERE user_id = target_user_id;

    DELETE FROM decision_votes          WHERE user_id = uid_text;
    DELETE FROM decision_tasks          WHERE created_by = target_user_id;
    DELETE FROM decisions               WHERE created_by = uid_text;

    DELETE FROM ai_lab_workflows        WHERE user_id = target_user_id;
    DELETE FROM ai_lab_templates        WHERE user_id = target_user_id;
    DELETE FROM ai_lab_outputs          WHERE user_id = target_user_id;

    DELETE FROM brainstorm_sessions     WHERE owner_id = target_user_id;
    DELETE FROM conversation_summaries  WHERE user_id = target_user_id;

    DELETE FROM attention_logs          WHERE user_id = target_user_id;
    DELETE FROM attention_settings      WHERE user_id = target_user_id;
    DELETE FROM focus_sessions          WHERE user_id = target_user_id;

    DELETE FROM archives                WHERE user_id = uid_text OR created_by = target_user_id;
    DELETE FROM saved_searches          WHERE user_id = target_user_id;

    DELETE FROM contacts                WHERE user_id = uid_text;
    DELETE FROM relationships           WHERE created_by = uid_text;
    DELETE FROM contact_circles         WHERE user_id = uid_text;
    DELETE FROM contact_goals           WHERE user_id = target_user_id;
    DELETE FROM relationship_profiles   WHERE user_id = target_user_id;
    DELETE FROM crm_actions             WHERE triggered_by_user_id = target_user_id;
    UPDATE crm_contacts SET pulse_user_id = NULL WHERE pulse_user_id = target_user_id;
    UPDATE crm_deals    SET linked_chat_id = NULL WHERE linked_chat_id = target_user_id;
    DELETE FROM crm_integrations        WHERE workspace_id = target_user_id;

    UPDATE ecosystem_alerts SET acknowledged_by = NULL WHERE acknowledged_by = target_user_id;
    DELETE FROM org_invites             WHERE invited_by = target_user_id;
    UPDATE org_members  SET invited_by = NULL WHERE invited_by = target_user_id;
    UPDATE share_invites SET accepted_by = NULL WHERE accepted_by = target_user_id;
    UPDATE user_sessions SET revoked_by_user_id = NULL WHERE revoked_by_user_id = target_user_id;

    DELETE FROM push_subscriptions      WHERE user_id = target_user_id;
    DELETE FROM oauth_connected_apps    WHERE user_id = target_user_id;

    DELETE FROM user_settings           WHERE user_id = target_user_id;
    DELETE FROM user_subscriptions      WHERE user_id = target_user_id;

    -- Membership first (guard bypassed), then drop now-empty owned workspaces
    -- (shared workspaces with other members are preserved).
    DELETE FROM workspace_members       WHERE user_id = target_user_id;
    DELETE FROM workspaces WHERE owner_id = target_user_id
      AND NOT EXISTS (SELECT 1 FROM workspace_members wm WHERE wm.workspace_id = workspaces.id);

    DELETE FROM pulse_users             WHERE auth_user_id = target_user_id;
    DELETE FROM user_profiles           WHERE id = target_user_id;
END;
$function$;