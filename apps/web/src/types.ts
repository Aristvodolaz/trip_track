// Mirrors the optimization service contracts (services/optimization/app/models.py and service.py).
export interface SettingsInput {
  strategy: string;
  mode: "POOLED" | "SPECIALIZED";
  horizon_start: string;
  horizon_days: number;
  time_limit_seconds: number;
  workers: number;
  simulation_runs: number;
  seed: number;
  hard_deadlines: boolean;
  [key: string]: unknown;
}

export interface EmployeeInput {
  id: string;
  name?: string;
  department?: string;
  role?: string;
  skills?: Record<string, number>;
  focus_factor?: number;
  utc_offset_minutes?: number;
  max_wip?: number;
  [key: string]: unknown;
}

export interface TaskInput {
  id: string;
  title?: string;
  project?: string;
  customer?: string;
  task_type?: string;
  status?: string;
  priority?: string;
  business_value?: number;
  complexity?: number;
  estimate_hours?: number | null;
  remaining_hours?: number | null;
  deadline?: string | null;
  deadline_type?: string;
  depends_on?: string[];
  current_assignee?: string | null;
  pinned_employee?: string | null; // закреплена за сотрудником (код): расчёт ставит только ему
  required_skills?: Record<string, number>;
  [key: string]: unknown;
}

export interface PlanningInput {
  settings: SettingsInput;
  employees: EmployeeInput[];
  tasks: TaskInput[];
  history: unknown[];
  synthetic?: boolean;
  [key: string]: unknown;
}

export interface Alternative {
  employee_id: string;
  feasible: boolean;
  finish?: string;
  meets_deadline?: boolean;
  delta_days_vs_plan?: number;
  reason?: string;
}

export interface Assignment {
  task_id: string;
  title: string;
  project: string;
  employee_id: string;
  start: string;
  finish: string;
  hours: number;
  slots: number;
  priority_score: number | null;
  deadline: string | null;
  deadline_type: string;
  fixed: boolean;
  reasons: string[];
  alternatives: Alternative[];
}

export interface Conflict {
  code: string;
  task_id?: string;
  task_ids?: string[];
  message: string;
  [key: string]: unknown;
}

export interface Forecast {
  runs: number;
  seed: number;
  confidence: "LOW" | "MEDIUM" | "HIGH";
  disclaimer: string;
  backlog: { p50_finish: string; p80_finish: string; p90_finish: string };
  tasks: Record<
    string,
    {
      employee_id: string;
      source: string;
      p50_start: string;
      p50_finish: string;
      p80_finish: string;
      p90_finish: string;
      deadline: string | null;
      deadline_probability: number | null;
      risk: "LOW" | "MEDIUM" | "HIGH" | "NONE";
    }
  >;
  calibration: { sufficient: boolean; n: number; min_required: number };
}

export interface PlanResult {
  status: "OPTIMAL" | "FEASIBLE" | "INFEASIBLE" | "UNKNOWN" | "EMPTY" | "NO_RESOURCES" | "INVALID_INPUT";
  message: string;
  is_proven_optimal: boolean;
  relaxed: boolean;
  strategy: string;
  mode: string;
  synthetic: boolean;
  horizon: { start: string; days: number };
  assignments: Assignment[];
  unscheduled: string[];
  conflicts: Conflict[];
  warnings: Conflict[];
  capacity: Record<string, { capacity_hours: number; available_hours: number; fixed_unavailable_hours: number }>;
  priorities: Record<string, { score: number; top_factors: string[]; reasons: string[] }>;
  forecast: Forecast | null;
  validation: { valid: boolean; checked: number; violations: Conflict[]; unscheduled: string[]; deadline_relaxed: string[] } | null;
  comparison: {
    heuristic: { objective: number; unscheduled: string[] };
    cpsat: { objective: number } | null;
    improvement_pct: number | null;
  } | null;
  solver: {
    status: string;
    hard_deadline_status?: string;
    objective: number | null;
    best_bound: number | null;
    gap: number | null;
    wall_time_s: number;
    num_variables: number;
    num_constraints: number;
    time_limit_s: number;
    workers: number;
    candidate_restriction?: boolean;
  } | null;
  timings_s: Record<string, number>;
}

export interface JobState {
  id: string;
  state: "QUEUED" | "RUNNING" | "DONE" | "FAILED";
  stage: string;
  result?: PlanResult;
  error?: string;
}

export interface CapacityResult {
  status: string;
  message?: string;
  team_size?: number;
  team_capacity_hours?: number;
  demand_hours?: number;
  deficit_hours?: number;
  fte_extra_capacity_based?: number | null;
  extra_employees_scheduling_based?: number | null;
  critical_path_hours?: number;
  scenarios?: {
    extra_employees: number;
    all_tasks_scheduled: boolean;
    hard_deadlines_missed: number;
    missed_task_ids: string[];
    all_deadlines_met: boolean;
    finish: string | null;
  }[];
  method?: Record<string, string>;
}
