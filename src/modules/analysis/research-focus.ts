import { createContext, useContext, useLayoutEffect } from "react";
import type { ResearchFocus } from "../../../contracts/research";
import type { FocusIssue } from "./node-availability";
export type Focus = ResearchFocus;
export const ObservedFocus = createContext<Focus | null>(null);
export const PublishFocusIssue = createContext<(v: FocusIssue) => void>(() => {});
export const PublishFocus = createContext<(v: Focus | null) => void>(() => {});
export function usePublishFocus(value: Focus | null) {
  const publish = useContext(PublishFocus);
  const key = JSON.stringify(value);
  useLayoutEffect(() => {
    publish(value);
    return () => publish(null);
  }, [publish, key]);
}
