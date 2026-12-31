import type { ComponentType } from 'react'
import {
  LazyAssignmentRules,
  LazyBrand,
  LazyDashboardSettings,
  LazyDefaults,
  LazyEmailAccounts,
  LazyEmailTemplates,
  LazyGeneral,
  LazyHierarchy,
  LazyHomeActions,
  LazyInviteUser,
  // LazyLeadSyncing, with its screen below.
  LazyPreferences,
  LazyProfile,
  LazySla,
  LazyTelephony,
  LazyUserEmailSettings,
  LazyUsers,
  LazyWhatsApp,
} from '@/lazy'
import type { SettingsScreen } from './settingsNav'

/** What each Settings screen draws, each its own chunk. */
export const SETTINGS_COMPONENTS: Record<SettingsScreen, ComponentType> = {
  profile: LazyProfile,
  'profile/email': LazyUserEmailSettings,
  preferences: LazyPreferences,
  general: LazyGeneral,
  dashboard: LazyDashboardSettings,
  brand: LazyBrand,
  defaults: LazyDefaults,
  'home-actions': LazyHomeActions,
  users: LazyUsers,
  invite: LazyInviteUser,
  hierarchy: LazyHierarchy,
  'assignment-rules': LazyAssignmentRules,
  'email-accounts': LazyEmailAccounts,
  'email-templates': LazyEmailTemplates,
  telephony: LazyTelephony,
  whatsapp: LazyWhatsApp,
  // Lead Syncing: the leads pulled in from Facebook lead forms. Off by the owner's decision of
  // 29 Dec 2026: Vue's menu has it commented out too, and the page asks for an `enabled` column
  // the backend's lead forms do not have. The page itself is kept (`settings/Lists.tsx`).
  // 'lead-syncing': LazyLeadSyncing,
  sla: LazySla,
}
