import { useMutation, useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { setToken } from '../lib/api';
import { login, meQuery } from '../lib/queries';

export const Route = createFileRoute('/me')({ component: MePage });

function MePage() {
  const [email, setEmail] = useState('demo@example.com');
  const me = useQuery({ ...meQuery(), retry: false });
  const signIn = useMutation({
    mutationFn: () => login(email),
    onSuccess: ({ token }) => {
      setToken(token);
      me.refetch();
    },
  });

  if (me.data) {
    return (
      <div className="space-y-2 rounded border bg-white p-4">
        <h1 className="font-semibold">Signed in as {me.data.name}</h1>
        <p>
          {me.data.email} · {me.data.role}
        </p>
        <button
          type="button"
          className="rounded border px-3 py-1 text-sm"
          onClick={() => {
            setToken(null);
            me.refetch();
          }}
        >
          Sign out
        </button>
      </div>
    );
  }

  return (
    <form
      className="space-y-2 rounded border bg-white p-4"
      onSubmit={(e) => {
        e.preventDefault();
        signIn.mutate();
      }}
    >
      <label className="block text-sm" htmlFor="email">
        Email
      </label>
      <input
        id="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="w-full rounded border px-2 py-1"
      />
      <button type="submit" className="rounded bg-slate-900 px-3 py-1.5 text-sm text-white">
        Sign in
      </button>
      {signIn.error && <p className="text-sm text-red-600">{signIn.error.message}</p>}
    </form>
  );
}
