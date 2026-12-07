import { Suspense } from "react";
import { redirect } from "next/navigation";
import { questionnaireHref, doorNext } from "@/app/create/door";
import { RegisterScreen } from "./register-screen";

type PageProps = {
  searchParams: Promise<{
    signin?: string | string[];
    next?: string | string[];
    email?: string | string[];
  }>;
};

function one(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.trim() || undefined;
}

/** Sign in only. A bare /register goes to Sign up on /create. */
export default async function RegisterPage({ searchParams }: PageProps) {
  const query = await searchParams;
  if (one(query.signin) !== "1") {
    redirect(questionnaireHref(doorNext(one(query.next)) ?? null, one(query.email)));
  }
  return (
    <Suspense>
      <RegisterScreen />
    </Suspense>
  );
}
