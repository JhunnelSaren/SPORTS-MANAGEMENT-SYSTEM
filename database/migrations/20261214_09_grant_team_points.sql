-- Grant DML table privileges on newly created public.team_points (protected by RLS policies)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.team_points TO authenticated, service_role;
