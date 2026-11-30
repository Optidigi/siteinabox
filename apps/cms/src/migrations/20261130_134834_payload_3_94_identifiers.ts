import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// The foreign keys on appointment_notification_deliveries.appointment_id and
// appointment_calendar_events.connection_id are deliberately left out.
// 20260901_150000_appointment_integrations created them by hand under short
// names with ON DELETE CASCADE, so the generator's snapshot does not describe
// them. Their names are within the 63-character limit and stay unchanged.
//
// legal_notification_deliveries.requirement_id and
// preview_access_grants.generation_run_id were also created by hand with
// ON DELETE CASCADE. They are renamed here and keep CASCADE, not the generated
// SET NULL, so delete behaviour does not change.
export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "tenants" DROP CONSTRAINT "tenants_billing_suspension_agreement_id_billing_agreements_id_fk";

  ALTER TABLE "site_generation_runs" DROP CONSTRAINT "site_generation_runs_intake_submission_id_intake_submissions_id_fk";

  ALTER TABLE "published_site_snapshots" DROP CONSTRAINT "published_site_snapshots_source_generation_run_id_site_generation_runs_id_fk";

  ALTER TABLE "preview_access_grants" DROP CONSTRAINT "preview_access_grants_generation_run_id_site_generation_runs_id_fk";

  ALTER TABLE "checkout_progress_drafts" DROP CONSTRAINT "checkout_progress_drafts_preview_access_grant_id_preview_access_grants_id_fk";

  ALTER TABLE "checkout_progress_drafts" DROP CONSTRAINT "checkout_progress_drafts_generation_run_id_site_generation_runs_id_fk";

  ALTER TABLE "legal_publication_events" DROP CONSTRAINT "legal_publication_events_superseded_document_id_legal_documents_id_fk";

  ALTER TABLE "domain_renewal_cycles" DROP CONSTRAINT "domain_renewal_cycles_billing_agreement_id_billing_agreements_id_fk";

  ALTER TABLE "domain_migrations" DROP CONSTRAINT "domain_migrations_operator_work_authorization_order_id_orders_id_fk";

  ALTER TABLE "domain_migrations" DROP CONSTRAINT "domain_migrations_operator_work_authorization_payment_attempt_id_payment_attempts_id_fk";

  ALTER TABLE "microsoft_mail_provisioning_runs" DROP CONSTRAINT "microsoft_mail_provisioning_runs_mail_service_id_microsoft_mail_services_id_fk";

  ALTER TABLE "microsoft_mail_services" DROP CONSTRAINT "microsoft_mail_services_latest_run_id_microsoft_mail_provisioning_runs_id_fk";

  ALTER TABLE "microsoft_mail_setup_tokens" DROP CONSTRAINT "microsoft_mail_setup_tokens_provisioning_run_id_microsoft_mail_provisioning_runs_id_fk";

  ALTER TABLE "migration_checkout_secrets" DROP CONSTRAINT "migration_checkout_secrets_generation_run_id_site_generation_runs_id_fk";

  ALTER TABLE "migration_source_authorizations" DROP CONSTRAINT "migration_source_authorizations_generation_run_id_site_generation_runs_id_fk";

  ALTER TABLE "accounting_documents" DROP CONSTRAINT "accounting_documents_reverses_document_id_accounting_documents_id_fk";

  ALTER TABLE "commerce_notification_deliveries" DROP CONSTRAINT "commerce_notification_deliveries_billing_agreement_id_billing_agreements_id_fk";

  ALTER TABLE "commerce_notification_deliveries" DROP CONSTRAINT "commerce_notification_deliveries_renewal_cycle_id_domain_renewal_cycles_id_fk";

  ALTER TABLE "site_review_revisions" DROP CONSTRAINT "site_review_revisions_generation_run_id_site_generation_runs_id_fk";

  ALTER TABLE "communication_preference_events" DROP CONSTRAINT "communication_preference_events_preference_id_communication_preferences_id_fk";

  ALTER TABLE "legal_notification_deliveries" DROP CONSTRAINT "legal_notification_deliveries_requirement_id_legal_requirements_id_fk";

  ALTER TABLE "tenants" ADD CONSTRAINT "tenants_billing_suspension_agreement_id_billing_agr_af9f2a93_fk" FOREIGN KEY ("billing_suspension_agreement_id") REFERENCES "public"."billing_agreements"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "site_generation_runs" ADD CONSTRAINT "site_generation_runs_intake_submission_id_intake_su_d2188ce7_fk" FOREIGN KEY ("intake_submission_id") REFERENCES "public"."intake_submissions"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "published_site_snapshots" ADD CONSTRAINT "published_site_snapshots_source_generation_run_id_s_bd6ef38c_fk" FOREIGN KEY ("source_generation_run_id") REFERENCES "public"."site_generation_runs"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "preview_access_grants" ADD CONSTRAINT "preview_access_grants_generation_run_id_site_genera_589c397b_fk" FOREIGN KEY ("generation_run_id") REFERENCES "public"."site_generation_runs"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "checkout_progress_drafts" ADD CONSTRAINT "checkout_progress_drafts_preview_access_grant_id_pr_1f9bd1b9_fk" FOREIGN KEY ("preview_access_grant_id") REFERENCES "public"."preview_access_grants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "checkout_progress_drafts" ADD CONSTRAINT "checkout_progress_drafts_generation_run_id_site_gen_d21cd185_fk" FOREIGN KEY ("generation_run_id") REFERENCES "public"."site_generation_runs"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "legal_publication_events" ADD CONSTRAINT "legal_publication_events_superseded_document_id_leg_3bb763eb_fk" FOREIGN KEY ("superseded_document_id") REFERENCES "public"."legal_documents"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "domain_renewal_cycles" ADD CONSTRAINT "domain_renewal_cycles_billing_agreement_id_billing__1efb0771_fk" FOREIGN KEY ("billing_agreement_id") REFERENCES "public"."billing_agreements"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "domain_migrations" ADD CONSTRAINT "domain_migrations_operator_work_authorization_order_cc26b683_fk" FOREIGN KEY ("operator_work_authorization_order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "domain_migrations" ADD CONSTRAINT "domain_migrations_operator_work_authorization_payme_d07a3357_fk" FOREIGN KEY ("operator_work_authorization_payment_attempt_id") REFERENCES "public"."payment_attempts"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "microsoft_mail_provisioning_runs" ADD CONSTRAINT "microsoft_mail_provisioning_runs_mail_service_id_mi_a03d8014_fk" FOREIGN KEY ("mail_service_id") REFERENCES "public"."microsoft_mail_services"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "microsoft_mail_services" ADD CONSTRAINT "microsoft_mail_services_latest_run_id_microsoft_mai_6cda0c12_fk" FOREIGN KEY ("latest_run_id") REFERENCES "public"."microsoft_mail_provisioning_runs"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "microsoft_mail_setup_tokens" ADD CONSTRAINT "microsoft_mail_setup_tokens_provisioning_run_id_mic_5d454ca0_fk" FOREIGN KEY ("provisioning_run_id") REFERENCES "public"."microsoft_mail_provisioning_runs"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "migration_checkout_secrets" ADD CONSTRAINT "migration_checkout_secrets_generation_run_id_site_g_ddf02ea9_fk" FOREIGN KEY ("generation_run_id") REFERENCES "public"."site_generation_runs"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "migration_source_authorizations" ADD CONSTRAINT "migration_source_authorizations_generation_run_id_s_00a91567_fk" FOREIGN KEY ("generation_run_id") REFERENCES "public"."site_generation_runs"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "accounting_documents" ADD CONSTRAINT "accounting_documents_reverses_document_id_accountin_a5f66498_fk" FOREIGN KEY ("reverses_document_id") REFERENCES "public"."accounting_documents"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "commerce_notification_deliveries" ADD CONSTRAINT "commerce_notification_deliveries_billing_agreement__3ab6f728_fk" FOREIGN KEY ("billing_agreement_id") REFERENCES "public"."billing_agreements"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "commerce_notification_deliveries" ADD CONSTRAINT "commerce_notification_deliveries_renewal_cycle_id_d_46ba621b_fk" FOREIGN KEY ("renewal_cycle_id") REFERENCES "public"."domain_renewal_cycles"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "site_review_revisions" ADD CONSTRAINT "site_review_revisions_generation_run_id_site_genera_d2364f29_fk" FOREIGN KEY ("generation_run_id") REFERENCES "public"."site_generation_runs"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "communication_preference_events" ADD CONSTRAINT "communication_preference_events_preference_id_commu_6690e7d7_fk" FOREIGN KEY ("preference_id") REFERENCES "public"."communication_preferences"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "legal_notification_deliveries" ADD CONSTRAINT "legal_notification_deliveries_requirement_id_legal__098cb9d4_fk" FOREIGN KEY ("requirement_id") REFERENCES "public"."legal_requirements"("id") ON DELETE cascade ON UPDATE no action;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "tenants" DROP CONSTRAINT "tenants_billing_suspension_agreement_id_billing_agr_af9f2a93_fk";

  ALTER TABLE "site_generation_runs" DROP CONSTRAINT "site_generation_runs_intake_submission_id_intake_su_d2188ce7_fk";

  ALTER TABLE "published_site_snapshots" DROP CONSTRAINT "published_site_snapshots_source_generation_run_id_s_bd6ef38c_fk";

  ALTER TABLE "preview_access_grants" DROP CONSTRAINT "preview_access_grants_generation_run_id_site_genera_589c397b_fk";

  ALTER TABLE "checkout_progress_drafts" DROP CONSTRAINT "checkout_progress_drafts_preview_access_grant_id_pr_1f9bd1b9_fk";

  ALTER TABLE "checkout_progress_drafts" DROP CONSTRAINT "checkout_progress_drafts_generation_run_id_site_gen_d21cd185_fk";

  ALTER TABLE "legal_publication_events" DROP CONSTRAINT "legal_publication_events_superseded_document_id_leg_3bb763eb_fk";

  ALTER TABLE "domain_renewal_cycles" DROP CONSTRAINT "domain_renewal_cycles_billing_agreement_id_billing__1efb0771_fk";

  ALTER TABLE "domain_migrations" DROP CONSTRAINT "domain_migrations_operator_work_authorization_order_cc26b683_fk";

  ALTER TABLE "domain_migrations" DROP CONSTRAINT "domain_migrations_operator_work_authorization_payme_d07a3357_fk";

  ALTER TABLE "microsoft_mail_provisioning_runs" DROP CONSTRAINT "microsoft_mail_provisioning_runs_mail_service_id_mi_a03d8014_fk";

  ALTER TABLE "microsoft_mail_services" DROP CONSTRAINT "microsoft_mail_services_latest_run_id_microsoft_mai_6cda0c12_fk";

  ALTER TABLE "microsoft_mail_setup_tokens" DROP CONSTRAINT "microsoft_mail_setup_tokens_provisioning_run_id_mic_5d454ca0_fk";

  ALTER TABLE "migration_checkout_secrets" DROP CONSTRAINT "migration_checkout_secrets_generation_run_id_site_g_ddf02ea9_fk";

  ALTER TABLE "migration_source_authorizations" DROP CONSTRAINT "migration_source_authorizations_generation_run_id_s_00a91567_fk";

  ALTER TABLE "accounting_documents" DROP CONSTRAINT "accounting_documents_reverses_document_id_accountin_a5f66498_fk";

  ALTER TABLE "commerce_notification_deliveries" DROP CONSTRAINT "commerce_notification_deliveries_billing_agreement__3ab6f728_fk";

  ALTER TABLE "commerce_notification_deliveries" DROP CONSTRAINT "commerce_notification_deliveries_renewal_cycle_id_d_46ba621b_fk";

  ALTER TABLE "site_review_revisions" DROP CONSTRAINT "site_review_revisions_generation_run_id_site_genera_d2364f29_fk";

  ALTER TABLE "communication_preference_events" DROP CONSTRAINT "communication_preference_events_preference_id_commu_6690e7d7_fk";

  ALTER TABLE "legal_notification_deliveries" DROP CONSTRAINT "legal_notification_deliveries_requirement_id_legal__098cb9d4_fk";

  ALTER TABLE "tenants" ADD CONSTRAINT "tenants_billing_suspension_agreement_id_billing_agreements_id_fk" FOREIGN KEY ("billing_suspension_agreement_id") REFERENCES "public"."billing_agreements"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "site_generation_runs" ADD CONSTRAINT "site_generation_runs_intake_submission_id_intake_submissions_id_fk" FOREIGN KEY ("intake_submission_id") REFERENCES "public"."intake_submissions"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "published_site_snapshots" ADD CONSTRAINT "published_site_snapshots_source_generation_run_id_site_generation_runs_id_fk" FOREIGN KEY ("source_generation_run_id") REFERENCES "public"."site_generation_runs"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "preview_access_grants" ADD CONSTRAINT "preview_access_grants_generation_run_id_site_generation_runs_id_fk" FOREIGN KEY ("generation_run_id") REFERENCES "public"."site_generation_runs"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "checkout_progress_drafts" ADD CONSTRAINT "checkout_progress_drafts_preview_access_grant_id_preview_access_grants_id_fk" FOREIGN KEY ("preview_access_grant_id") REFERENCES "public"."preview_access_grants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "checkout_progress_drafts" ADD CONSTRAINT "checkout_progress_drafts_generation_run_id_site_generation_runs_id_fk" FOREIGN KEY ("generation_run_id") REFERENCES "public"."site_generation_runs"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "legal_publication_events" ADD CONSTRAINT "legal_publication_events_superseded_document_id_legal_documents_id_fk" FOREIGN KEY ("superseded_document_id") REFERENCES "public"."legal_documents"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "domain_renewal_cycles" ADD CONSTRAINT "domain_renewal_cycles_billing_agreement_id_billing_agreements_id_fk" FOREIGN KEY ("billing_agreement_id") REFERENCES "public"."billing_agreements"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "domain_migrations" ADD CONSTRAINT "domain_migrations_operator_work_authorization_order_id_orders_id_fk" FOREIGN KEY ("operator_work_authorization_order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "domain_migrations" ADD CONSTRAINT "domain_migrations_operator_work_authorization_payment_attempt_id_payment_attempts_id_fk" FOREIGN KEY ("operator_work_authorization_payment_attempt_id") REFERENCES "public"."payment_attempts"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "microsoft_mail_provisioning_runs" ADD CONSTRAINT "microsoft_mail_provisioning_runs_mail_service_id_microsoft_mail_services_id_fk" FOREIGN KEY ("mail_service_id") REFERENCES "public"."microsoft_mail_services"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "microsoft_mail_services" ADD CONSTRAINT "microsoft_mail_services_latest_run_id_microsoft_mail_provisioning_runs_id_fk" FOREIGN KEY ("latest_run_id") REFERENCES "public"."microsoft_mail_provisioning_runs"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "microsoft_mail_setup_tokens" ADD CONSTRAINT "microsoft_mail_setup_tokens_provisioning_run_id_microsoft_mail_provisioning_runs_id_fk" FOREIGN KEY ("provisioning_run_id") REFERENCES "public"."microsoft_mail_provisioning_runs"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "migration_checkout_secrets" ADD CONSTRAINT "migration_checkout_secrets_generation_run_id_site_generation_runs_id_fk" FOREIGN KEY ("generation_run_id") REFERENCES "public"."site_generation_runs"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "migration_source_authorizations" ADD CONSTRAINT "migration_source_authorizations_generation_run_id_site_generation_runs_id_fk" FOREIGN KEY ("generation_run_id") REFERENCES "public"."site_generation_runs"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "accounting_documents" ADD CONSTRAINT "accounting_documents_reverses_document_id_accounting_documents_id_fk" FOREIGN KEY ("reverses_document_id") REFERENCES "public"."accounting_documents"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "commerce_notification_deliveries" ADD CONSTRAINT "commerce_notification_deliveries_billing_agreement_id_billing_agreements_id_fk" FOREIGN KEY ("billing_agreement_id") REFERENCES "public"."billing_agreements"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "commerce_notification_deliveries" ADD CONSTRAINT "commerce_notification_deliveries_renewal_cycle_id_domain_renewal_cycles_id_fk" FOREIGN KEY ("renewal_cycle_id") REFERENCES "public"."domain_renewal_cycles"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "site_review_revisions" ADD CONSTRAINT "site_review_revisions_generation_run_id_site_generation_runs_id_fk" FOREIGN KEY ("generation_run_id") REFERENCES "public"."site_generation_runs"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "communication_preference_events" ADD CONSTRAINT "communication_preference_events_preference_id_communication_preferences_id_fk" FOREIGN KEY ("preference_id") REFERENCES "public"."communication_preferences"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "legal_notification_deliveries" ADD CONSTRAINT "legal_notification_deliveries_requirement_id_legal_requirements_id_fk" FOREIGN KEY ("requirement_id") REFERENCES "public"."legal_requirements"("id") ON DELETE cascade ON UPDATE no action;`)
}
