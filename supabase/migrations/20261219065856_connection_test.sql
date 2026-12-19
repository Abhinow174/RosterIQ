CREATE TABLE public.todos (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.todos ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.todos TO anon, authenticated;
GRANT SELECT ON public.todos TO service_role;

CREATE POLICY "Allow public read access"
ON public.todos
FOR SELECT
TO anon, authenticated
USING (true);

INSERT INTO public.todos (title)
VALUES ('RosterIQ database connection successful');
