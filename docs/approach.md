# Approach note

RosterIQ treats workforce planning as a constraint satisfaction and resource allocation problem instead of a static timetable. The application is split into Next.js presentation, a FastAPI business layer, Supabase PostgreSQL storage, an OR-Tools CP-SAT optimisation engine, and an independent Python validation layer.

The database explicitly separates employee qualification, availability, brand/process operating requirements, and actual date-specific assignments. CP-SAT enforces mandatory constraints and optimises preferences, while a fallback model minimises staffing shortages if complete coverage is impossible. The validator returns structured coverage gaps and ranks available eligible backups using remaining workload capacity. Manual configuration and roster edits are revalidated, and complete schedules are saved atomically through a restricted PostgreSQL function.

The implementation uses workload units instead of clock-based shifts and prorates weekly offs within the chosen month. It is intended as a fictional-data MVP; role-based authorization, cross-month rest history and a formal publication workflow are planned improvements.
