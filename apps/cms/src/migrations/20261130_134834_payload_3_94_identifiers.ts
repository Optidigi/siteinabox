import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// Payload 3.94.1 shortens Postgres identifiers over 63 characters. These
// foreign keys are renamed in place: no revalidation, and their columns,
// targets and ON DELETE rules stay as they are. Postgres had truncated the old
// names to 63 characters, and truncates them the same way here.
//
// Hand-written migrations differ from the generator's JSON snapshot on many
// foreign keys, mostly in ON DELETE rules. Review every later generated foreign
// key change before committing it. The cases this upgrade ran into:
// - appointment_notification_deliveries.appointment_id and
//   appointment_calendar_events.connection_id keep their short hand-written
//   names with ON DELETE CASCADE. They are not renamed here.
// - legal_notification_deliveries.requirement_id and
//   preview_access_grants.generation_run_id are ON DELETE CASCADE in the
//   database; the snapshot says SET NULL.

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "tenants" RENAME CONSTRAINT "tenants_billing_suspension_agreement_id_billing_agreements_id_fk" TO "tenants_billing_suspension_agreement_id_billing_agr_af9f2a93_fk";
   ALTER TABLE "site_generation_runs" RENAME CONSTRAINT "site_generation_runs_intake_submission_id_intake_submissions_id_fk" TO "site_generation_runs_intake_submission_id_intake_su_d2188ce7_fk";
   ALTER TABLE "published_site_snapshots" RENAME CONSTRAINT "published_site_snapshots_source_generation_run_id_site_generation_runs_id_fk" TO "published_site_snapshots_source_generation_run_id_s_bd6ef38c_fk";
   ALTER TABLE "preview_access_grants" RENAME CONSTRAINT "preview_access_grants_generation_run_id_site_generation_runs_id_fk" TO "preview_access_grants_generation_run_id_site_genera_589c397b_fk";
   ALTER TABLE "checkout_progress_drafts" RENAME CONSTRAINT "checkout_progress_drafts_preview_access_grant_id_preview_access_grants_id_fk" TO "checkout_progress_drafts_preview_access_grant_id_pr_1f9bd1b9_fk";
   ALTER TABLE "checkout_progress_drafts" RENAME CONSTRAINT "checkout_progress_drafts_generation_run_id_site_generation_runs_id_fk" TO "checkout_progress_drafts_generation_run_id_site_gen_d21cd185_fk";
   ALTER TABLE "legal_publication_events" RENAME CONSTRAINT "legal_publication_events_superseded_document_id_legal_documents_id_fk" TO "legal_publication_events_superseded_document_id_leg_3bb763eb_fk";
   ALTER TABLE "domain_renewal_cycles" RENAME CONSTRAINT "domain_renewal_cycles_billing_agreement_id_billing_agreements_id_fk" TO "domain_renewal_cycles_billing_agreement_id_billing__1efb0771_fk";
   ALTER TABLE "domain_migrations" RENAME CONSTRAINT "domain_migrations_operator_work_authorization_order_id_orders_id_fk" TO "domain_migrations_operator_work_authorization_order_cc26b683_fk";
   ALTER TABLE "domain_migrations" RENAME CONSTRAINT "domain_migrations_operator_work_authorization_payment_attempt_id_payment_attempts_id_fk" TO "domain_migrations_operator_work_authorization_payme_d07a3357_fk";
   ALTER TABLE "microsoft_mail_provisioning_runs" RENAME CONSTRAINT "microsoft_mail_provisioning_runs_mail_service_id_microsoft_mail_services_id_fk" TO "microsoft_mail_provisioning_runs_mail_service_id_mi_a03d8014_fk";
   ALTER TABLE "microsoft_mail_services" RENAME CONSTRAINT "microsoft_mail_services_latest_run_id_microsoft_mail_provisioning_runs_id_fk" TO "microsoft_mail_services_latest_run_id_microsoft_mai_6cda0c12_fk";
   ALTER TABLE "microsoft_mail_setup_tokens" RENAME CONSTRAINT "microsoft_mail_setup_tokens_provisioning_run_id_microsoft_mail_provisioning_runs_id_fk" TO "microsoft_mail_setup_tokens_provisioning_run_id_mic_5d454ca0_fk";
   ALTER TABLE "migration_checkout_secrets" RENAME CONSTRAINT "migration_checkout_secrets_generation_run_id_site_generation_runs_id_fk" TO "migration_checkout_secrets_generation_run_id_site_g_ddf02ea9_fk";
   ALTER TABLE "migration_source_authorizations" RENAME CONSTRAINT "migration_source_authorizations_generation_run_id_site_generation_runs_id_fk" TO "migration_source_authorizations_generation_run_id_s_00a91567_fk";
   ALTER TABLE "accounting_documents" RENAME CONSTRAINT "accounting_documents_reverses_document_id_accounting_documents_id_fk" TO "accounting_documents_reverses_document_id_accountin_a5f66498_fk";
   ALTER TABLE "commerce_notification_deliveries" RENAME CONSTRAINT "commerce_notification_deliveries_billing_agreement_id_billing_agreements_id_fk" TO "commerce_notification_deliveries_billing_agreement__3ab6f728_fk";
   ALTER TABLE "commerce_notification_deliveries" RENAME CONSTRAINT "commerce_notification_deliveries_renewal_cycle_id_domain_renewal_cycles_id_fk" TO "commerce_notification_deliveries_renewal_cycle_id_d_46ba621b_fk";
   ALTER TABLE "site_review_revisions" RENAME CONSTRAINT "site_review_revisions_generation_run_id_site_generation_runs_id_fk" TO "site_review_revisions_generation_run_id_site_genera_d2364f29_fk";
   ALTER TABLE "communication_preference_events" RENAME CONSTRAINT "communication_preference_events_preference_id_communication_preferences_id_fk" TO "communication_preference_events_preference_id_commu_6690e7d7_fk";
   ALTER TABLE "legal_notification_deliveries" RENAME CONSTRAINT "legal_notification_deliveries_requirement_id_legal_requirements_id_fk" TO "legal_notification_deliveries_requirement_id_legal__098cb9d4_fk";
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "tenants" RENAME CONSTRAINT "tenants_billing_suspension_agreement_id_billing_agr_af9f2a93_fk" TO "tenants_billing_suspension_agreement_id_billing_agreements_id_fk";
   ALTER TABLE "site_generation_runs" RENAME CONSTRAINT "site_generation_runs_intake_submission_id_intake_su_d2188ce7_fk" TO "site_generation_runs_intake_submission_id_intake_submissions_id_fk";
   ALTER TABLE "published_site_snapshots" RENAME CONSTRAINT "published_site_snapshots_source_generation_run_id_s_bd6ef38c_fk" TO "published_site_snapshots_source_generation_run_id_site_generation_runs_id_fk";
   ALTER TABLE "preview_access_grants" RENAME CONSTRAINT "preview_access_grants_generation_run_id_site_genera_589c397b_fk" TO "preview_access_grants_generation_run_id_site_generation_runs_id_fk";
   ALTER TABLE "checkout_progress_drafts" RENAME CONSTRAINT "checkout_progress_drafts_preview_access_grant_id_pr_1f9bd1b9_fk" TO "checkout_progress_drafts_preview_access_grant_id_preview_access_grants_id_fk";
   ALTER TABLE "checkout_progress_drafts" RENAME CONSTRAINT "checkout_progress_drafts_generation_run_id_site_gen_d21cd185_fk" TO "checkout_progress_drafts_generation_run_id_site_generation_runs_id_fk";
   ALTER TABLE "legal_publication_events" RENAME CONSTRAINT "legal_publication_events_superseded_document_id_leg_3bb763eb_fk" TO "legal_publication_events_superseded_document_id_legal_documents_id_fk";
   ALTER TABLE "domain_renewal_cycles" RENAME CONSTRAINT "domain_renewal_cycles_billing_agreement_id_billing__1efb0771_fk" TO "domain_renewal_cycles_billing_agreement_id_billing_agreements_id_fk";
   ALTER TABLE "domain_migrations" RENAME CONSTRAINT "domain_migrations_operator_work_authorization_order_cc26b683_fk" TO "domain_migrations_operator_work_authorization_order_id_orders_id_fk";
   ALTER TABLE "domain_migrations" RENAME CONSTRAINT "domain_migrations_operator_work_authorization_payme_d07a3357_fk" TO "domain_migrations_operator_work_authorization_payment_attempt_id_payment_attempts_id_fk";
   ALTER TABLE "microsoft_mail_provisioning_runs" RENAME CONSTRAINT "microsoft_mail_provisioning_runs_mail_service_id_mi_a03d8014_fk" TO "microsoft_mail_provisioning_runs_mail_service_id_microsoft_mail_services_id_fk";
   ALTER TABLE "microsoft_mail_services" RENAME CONSTRAINT "microsoft_mail_services_latest_run_id_microsoft_mai_6cda0c12_fk" TO "microsoft_mail_services_latest_run_id_microsoft_mail_provisioning_runs_id_fk";
   ALTER TABLE "microsoft_mail_setup_tokens" RENAME CONSTRAINT "microsoft_mail_setup_tokens_provisioning_run_id_mic_5d454ca0_fk" TO "microsoft_mail_setup_tokens_provisioning_run_id_microsoft_mail_provisioning_runs_id_fk";
   ALTER TABLE "migration_checkout_secrets" RENAME CONSTRAINT "migration_checkout_secrets_generation_run_id_site_g_ddf02ea9_fk" TO "migration_checkout_secrets_generation_run_id_site_generation_runs_id_fk";
   ALTER TABLE "migration_source_authorizations" RENAME CONSTRAINT "migration_source_authorizations_generation_run_id_s_00a91567_fk" TO "migration_source_authorizations_generation_run_id_site_generation_runs_id_fk";
   ALTER TABLE "accounting_documents" RENAME CONSTRAINT "accounting_documents_reverses_document_id_accountin_a5f66498_fk" TO "accounting_documents_reverses_document_id_accounting_documents_id_fk";
   ALTER TABLE "commerce_notification_deliveries" RENAME CONSTRAINT "commerce_notification_deliveries_billing_agreement__3ab6f728_fk" TO "commerce_notification_deliveries_billing_agreement_id_billing_agreements_id_fk";
   ALTER TABLE "commerce_notification_deliveries" RENAME CONSTRAINT "commerce_notification_deliveries_renewal_cycle_id_d_46ba621b_fk" TO "commerce_notification_deliveries_renewal_cycle_id_domain_renewal_cycles_id_fk";
   ALTER TABLE "site_review_revisions" RENAME CONSTRAINT "site_review_revisions_generation_run_id_site_genera_d2364f29_fk" TO "site_review_revisions_generation_run_id_site_generation_runs_id_fk";
   ALTER TABLE "communication_preference_events" RENAME CONSTRAINT "communication_preference_events_preference_id_commu_6690e7d7_fk" TO "communication_preference_events_preference_id_communication_preferences_id_fk";
   ALTER TABLE "legal_notification_deliveries" RENAME CONSTRAINT "legal_notification_deliveries_requirement_id_legal__098cb9d4_fk" TO "legal_notification_deliveries_requirement_id_legal_requirements_id_fk";
  `)
}
