import { QueryClient } from "@tanstack/react-query";

// One client for the whole app, importable outside React (the auth listener
// and sign-out need it).
export const queryClient = new QueryClient();
