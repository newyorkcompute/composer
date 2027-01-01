import { startTransition, type FormEvent } from "react";

/** For `onSubmit`. Unlike a form's `action`, it leaves what people typed in place when something goes wrong. */
export const submitTo = (action: (form: FormData) => void) => (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  startTransition(() => action(form));
};
