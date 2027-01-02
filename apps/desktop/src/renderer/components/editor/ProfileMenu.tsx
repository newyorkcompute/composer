"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import {
  ChevronsUpDown,
  CircleUser,
  ExternalLink,
  Gauge,
  Gift,
  LogOut,
  Megaphone,
  Settings,
} from "lucide-react";

import { Avatar } from "@composer/ui/components/avatar";
import { Button } from "@composer/ui/components/button";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuShortcut,
  MenuTrigger,
} from "@composer/ui/components/menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@composer/ui/components/tooltip";
import { getCredits, subscribeCredits } from "@/hooks/credits";
import type { Profile } from "@/hooks/useProfile";
import { IS_MAC } from "@/lib/editor/is-mac";
import { SETTINGS_SHORTCUT, shortcutLabel } from "@/lib/editor/shortcut-list";

interface ProfileMenuProps {
  profile: Profile;
  onOpenSettings: () => void;
  onShowNews: () => void;
  onSendFeedback: () => void;
  /** Only the picture, for where there is no room for the name. */
  compact?: boolean;
}

/** The way to everything about the app and the person, in the window's bottom left corner. */
export function ProfileMenu({ compact = false, ...props }: ProfileMenuProps) {
  const { email, name, status, isWaiting, signIn } = props.profile;
  const canSignIn = !email && status?.isAvailable;

  return (
    <div className={compact ? "flex items-center gap-1" : "flex w-full items-center gap-1"}>
      {canSignIn ? (
        <>
          <Button
            variant="ghost"
            size="sm"
            className={compact ? undefined : "mr-auto"}
            onClick={() => void signIn()}
          >
            <CircleUser className="size-5" aria-hidden />
            {isWaiting ? "Open browser again" : "Sign in"}
          </Button>
          <IconAction label="Settings" onClick={props.onOpenSettings}>
            <Settings aria-hidden />
          </IconAction>
        </>
      ) : (
        <PersonMenu {...props} label={name ?? "Settings"} compact={compact} />
      )}
      <IconAction label="Send feedback" onClick={props.onSendFeedback}>
        <Megaphone aria-hidden />
      </IconAction>
    </div>
  );
}

function IconAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="quiet" size="icon-sm" aria-label={label} onClick={onClick} />}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

function PersonMenu({
  profile,
  label,
  onOpenSettings,
  onShowNews,
  onSendFeedback,
  compact,
}: ProfileMenuProps & { label: string }) {
  const { email, picture } = profile;
  const credits = useSyncExternalStore(subscribeCredits, getCredits)?.credits ?? null;

  return (
    <Menu
      onAction={(value) => {
        switch (value) {
          case "settings":
            onOpenSettings();
            break;
          case "usage":
            void window.composer.account.openPage("account");
            break;
          case "whats-new":
            onShowNews();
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
        className={compact ? "shrink-0" : "h-8 min-w-0 flex-1 justify-start"}
        aria-label={`Profile menu: ${label}`}
        title={compact ? label : undefined}
      >
        {email ? (
          <Avatar name={label} picture={picture} className="size-6" />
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
        {email && (
          <MenuGroup>
            <MenuGroupLabel variant="caption">
              <span className="truncate" title={email}>{email}</span>
            </MenuGroupLabel>
          </MenuGroup>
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
        <MenuItem value="whats-new" compact>
          <MenuItemIcon><Gift /></MenuItemIcon>
          What’s new
        </MenuItem>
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
