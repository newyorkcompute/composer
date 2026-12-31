"use client";

import { useSyncExternalStore } from "react";
import {
  ChevronsUpDown,
  CircleUser,
  ExternalLink,
  Gauge,
  LogIn,
  LogOut,
  Megaphone,
  Settings,
} from "lucide-react";

import { Avatar } from "@composer/ui/components/avatar";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuShortcut,
  MenuTrigger,
} from "@composer/ui/components/menu";
import { getCredits, subscribeCredits } from "@/hooks/credits";
import type { Profile } from "@/hooks/useProfile";
import { IS_MAC } from "@/lib/editor/is-mac";
import { SETTINGS_SHORTCUT, shortcutLabel } from "@/lib/editor/shortcut-list";

interface ProfileMenuProps {
  profile: Profile;
  onOpenSettings: () => void;
  onSendFeedback: () => void;
  /** Only the picture, for where there is no room for the email address. */
  compact?: boolean;
}

/** The way to everything about the app and the person, in the window's bottom left corner. */
export function ProfileMenu({
  profile,
  onOpenSettings,
  onSendFeedback,
  compact = false,
}: ProfileMenuProps) {
  const { email, picture, status, isWaiting, signIn } = profile;
  const credits = useSyncExternalStore(subscribeCredits, getCredits)?.credits ?? null;
  const canSignIn = status?.isAvailable === true && !email;
  const label = email ?? (canSignIn ? "Not signed in" : "Settings");

  return (
    <Menu
      onAction={(value) => {
        switch (value) {
          case "sign-in":
            void signIn();
            break;
          case "settings":
            onOpenSettings();
            break;
          case "usage":
            void window.composer.account.openPage();
            break;
          case "feedback":
            onSendFeedback();
            break;
          case "sign-out":
            void window.composer.account.signOut();
        }
      }}
    >
      <MenuTrigger
        variant="quiet"
        size={compact ? "icon-sm" : "sm"}
        className={compact ? "shrink-0" : "h-8 w-full justify-start"}
        aria-label={`Profile menu: ${label}`}
        title={compact ? label : undefined}
      >
        {email ? (
          <Avatar name={email} picture={picture} className="size-6" />
        ) : (
          <CircleUser className="size-5" aria-hidden />
        )}
        {!compact && (
          <>
            <span className="min-w-0 flex-1 truncate text-left">{label}</span>
            <ChevronsUpDown className="size-3.5" aria-hidden />
          </>
        )}
      </MenuTrigger>
      <MenuContent side="top" align="start" className="w-60">
        {canSignIn && (
          <>
            <MenuItem value="sign-in" compact>
              <MenuItemIcon><LogIn /></MenuItemIcon>
              {isWaiting ? "Open the browser again" : "Sign in"}
            </MenuItem>
            <MenuSeparator />
          </>
        )}
        <MenuItem value="settings" label="Settings" compact>
          <MenuItemIcon><Settings /></MenuItemIcon>
          Settings
          <MenuShortcut>{shortcutLabel(SETTINGS_SHORTCUT, IS_MAC)}</MenuShortcut>
        </MenuItem>
        {email && (
          <MenuItem value="usage" label="Usage" compact>
            <MenuItemIcon><Gauge /></MenuItemIcon>
            Usage
            <span className="ml-auto flex items-center gap-1.5 text-xs font-normal text-muted-foreground tabular-nums">
              {credits !== null && `${credits.toLocaleString("en")} left`}
              <ExternalLink className="size-3" aria-label="Opens in your browser" />
            </span>
          </MenuItem>
        )}
        <MenuItem value="feedback" compact>
          <MenuItemIcon><Megaphone /></MenuItemIcon>
          Send feedback
        </MenuItem>
        {email && (
          <>
            <MenuSeparator />
            <MenuItem value="sign-out" compact>
              <MenuItemIcon><LogOut /></MenuItemIcon>
              Sign out
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  );
}
