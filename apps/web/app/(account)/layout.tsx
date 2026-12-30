import { AccountPage } from "@/components/AccountPage";

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return <AccountPage>{children}</AccountPage>;
}
