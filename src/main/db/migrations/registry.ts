import sql0 from './sql/001_initial_schema.sql?raw'
import sql1 from './sql/002_seed_default_agents.sql?raw'
import sql2 from './sql/003_create_tool_calls_table.sql?raw'
import sql3 from './sql/004_create_custom_models_table.sql?raw'
import sql4 from './sql/005_add_tokens_to_conversations.sql?raw'
import sql5 from './sql/006_add_summary_flags_to_conversations.sql?raw'
import sql6 from './sql/007_add_duration_to_conversations.sql?raw'
import sql7 from './sql/008_create_app_settings_table.sql?raw'
import sql8 from './sql/009_add_title_to_terminal_sessions.sql?raw'
import sql9 from './sql/010_create_terminal_commands_table.sql?raw'
import sql10 from './sql/011_create_chat_sessions_table.sql?raw'
import sql11 from './sql/012_add_selected_model_to_chat_sessions.sql?raw'
import sql12 from './sql/013_add_is_compacted_to_conversations.sql?raw'
import sql13 from './sql/014_add_reasoning_to_conversations.sql?raw'
import sql14 from './sql/015_add_reasoning_parts_to_conversations.sql?raw'
import sql15 from './sql/016_add_tool_call_metadata.sql?raw'
import sql16 from './sql/017_create_execution_runs_table.sql?raw'
import sql17 from './sql/018_add_attachments_to_conversations.sql?raw'
import sql18 from './sql/019_create_image_description_cache_table.sql?raw'
import sql19 from './sql/020_add_capabilities_to_custom_models.sql?raw'
import sql20 from './sql/021_create_orchestration_logs_table.sql?raw'
import sql21 from './sql/022_seed_worker_agents.sql?raw'
import sql22 from './sql/023_migrate_legacy_executor_tools.sql?raw'
import sql23 from './sql/024_add_model_provider_to_conversations.sql?raw'
import sql24 from './sql/025_add_token_query_indexes.sql?raw'
import sql25 from './sql/026_ensure_executor_web_and_mcp_tools.sql?raw'
import sql26 from './sql/027_add_context_window_to_custom_models.sql?raw'
import sql27 from './sql/028_ensure_folder_mutation_tools.sql?raw'
import sql28 from './sql/029_ensure_batch_scaffold_tools.sql?raw'
import sql29 from './sql/030_create_custom_providers_table.sql?raw'
import sql30 from './sql/031_create_tool_execution_checkpoints_table.sql?raw'
import sql31 from './sql/032_add_session_id_to_tool_calls.sql?raw'
import sql32 from './sql/033_add_cache_tokens_to_conversations.sql?raw'
import sql33 from './sql/034_add_max_output_to_custom_models.sql?raw'
import sql34 from './sql/035_rename_provider_to_host_in_custom_models.sql?raw'
import sql35 from './sql/037_create_mcp_servers_table.sql?raw'
import sql36 from './sql/038_create_mcp_tools_cache.sql?raw'
import sql37 from './sql/039_seed_exa_mcp_and_logs.sql?raw'
import sql38 from './sql/040_add_bound_terminal_to_chat_sessions.sql?raw'
import sql39 from './sql/041_terminal_session_scrollback.sql?raw'
import sql40 from './sql/042_add_playbook_id_to_chat_sessions.sql?raw'

export interface SqlMigration {
  name: string
  sql: string
}

export const SQL_MIGRATIONS: SqlMigration[] = [
  { name: '001_initial_schema', sql: sql0 },
  { name: '002_seed_default_agents', sql: sql1 },
  { name: '003_create_tool_calls_table', sql: sql2 },
  { name: '004_create_custom_models_table', sql: sql3 },
  { name: '005_add_tokens_to_conversations', sql: sql4 },
  { name: '006_add_summary_flags_to_conversations', sql: sql5 },
  { name: '007_add_duration_to_conversations', sql: sql6 },
  { name: '008_create_app_settings_table', sql: sql7 },
  { name: '009_add_title_to_terminal_sessions', sql: sql8 },
  { name: '010_create_terminal_commands_table', sql: sql9 },
  { name: '011_create_chat_sessions_table', sql: sql10 },
  { name: '012_add_selected_model_to_chat_sessions', sql: sql11 },
  { name: '013_add_is_compacted_to_conversations', sql: sql12 },
  { name: '014_add_reasoning_to_conversations', sql: sql13 },
  { name: '015_add_reasoning_parts_to_conversations', sql: sql14 },
  { name: '016_add_tool_call_metadata', sql: sql15 },
  { name: '017_create_execution_runs_table', sql: sql16 },
  { name: '018_add_attachments_to_conversations', sql: sql17 },
  { name: '019_create_image_description_cache_table', sql: sql18 },
  { name: '020_add_capabilities_to_custom_models', sql: sql19 },
  { name: '021_create_orchestration_logs_table', sql: sql20 },
  { name: '022_seed_worker_agents', sql: sql21 },
  { name: '023_migrate_legacy_executor_tools', sql: sql22 },
  { name: '024_add_model_provider_to_conversations', sql: sql23 },
  { name: '025_add_token_query_indexes', sql: sql24 },
  { name: '026_ensure_executor_web_and_mcp_tools', sql: sql25 },
  { name: '027_add_context_window_to_custom_models', sql: sql26 },
  { name: '028_ensure_folder_mutation_tools', sql: sql27 },
  { name: '029_ensure_batch_scaffold_tools', sql: sql28 },
  { name: '030_create_custom_providers_table', sql: sql29 },
  { name: '031_create_tool_execution_checkpoints_table', sql: sql30 },
  { name: '032_add_session_id_to_tool_calls', sql: sql31 },
  { name: '033_add_cache_tokens_to_conversations', sql: sql32 },
  { name: '034_add_max_output_to_custom_models', sql: sql33 },
  { name: '035_rename_provider_to_host_in_custom_models', sql: sql34 },
  { name: '037_create_mcp_servers_table', sql: sql35 },
  { name: '038_create_mcp_tools_cache', sql: sql36 },
  { name: '039_seed_exa_mcp_and_logs', sql: sql37 },
  { name: '040_add_bound_terminal_to_chat_sessions', sql: sql38 },
  { name: '041_terminal_session_scrollback', sql: sql39 },
  { name: '042_add_playbook_id_to_chat_sessions', sql: sql40 }
]
