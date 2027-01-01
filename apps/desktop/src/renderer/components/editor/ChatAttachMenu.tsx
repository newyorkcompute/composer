"use client";

import { useRef, type Ref } from "react";
import { AudioLines, Image, Mic, Plus } from "lucide-react";

import { Input } from "@composer/ui/components/input";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuTrigger,
} from "@composer/ui/components/menu";
import { AUDIO_EXTENSIONS } from "../../../shared/import-file-types";

const AUDIO_FILES = AUDIO_EXTENSIONS.map((extension) => `.${extension}`).join();

function FilePicker({
  inputRef,
  label,
  accept,
  multiple,
  onFiles,
}: {
  inputRef: Ref<HTMLInputElement>;
  label: string;
  accept: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
}) {
  return (
    <Input
      ref={inputRef}
      type="file"
      accept={accept}
      multiple={multiple}
      hidden
      aria-label={label}
      onChange={({ currentTarget }) => {
        onFiles([...(currentTarget.files ?? [])]);
        // Otherwise picking the same file again does nothing.
        currentTarget.value = "";
      }}
    />
  );
}

/** What can go with a message besides words. */
export function ChatAttachMenu({
  disabled,
  audioDisabled,
  onPictures,
  onHum,
  onAudioFile,
}: {
  disabled: boolean;
  /** Audio goes into the song at once, so not while the chat works on that. */
  audioDisabled: boolean;
  onPictures: (files: File[]) => void;
  onHum: () => void;
  onAudioFile: (file: File) => void;
}) {
  const picturesRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <FilePicker
        inputRef={picturesRef}
        label="Pictures"
        accept="image/*"
        multiple
        onFiles={onPictures}
      />
      <FilePicker
        inputRef={audioRef}
        label="Audio file"
        accept={AUDIO_FILES}
        onFiles={([file]) => file && onAudioFile(file)}
      />
      <Menu>
        <MenuTrigger variant="quiet" size="icon-sm" aria-label="Add to message" disabled={disabled}>
          <Plus />
        </MenuTrigger>
        <MenuContent side="top" align="start">
          <MenuItem compact onSelect={() => picturesRef.current?.click()}>
            <MenuItemIcon>
              <Image />
            </MenuItemIcon>
            Add a picture
          </MenuItem>
          <MenuItem compact disabled={audioDisabled} onSelect={onHum}>
            <MenuItemIcon>
              <Mic />
            </MenuItemIcon>
            Hum or sing
          </MenuItem>
          <MenuItem compact disabled={audioDisabled} onSelect={() => audioRef.current?.click()}>
            <MenuItemIcon>
              <AudioLines />
            </MenuItemIcon>
            Choose an audio file
          </MenuItem>
        </MenuContent>
      </Menu>
    </>
  );
}
