// Stands in for expo-router: records navigation and lets a test set the
// parameters of the screen it renders.

import { useEffect, useSyncExternalStore } from 'react';

type Params = Record<string, string>;
type Target = string | { pathname: string; params?: Params };
export interface Step { how: string; to: string; params: Params }

/** Every navigation since the last reset. */
export const steps: Step[] = [];

let params: Params = {};
let focused = true;
const listeners = new Set<() => void>();

export function setParams(next: Params): void {
    params = next;
    listeners.forEach((notify) => notify());
}

/** Leaves the rendered screen, or comes back to it, while it stays mounted. */
export function setFocused(next: boolean): void {
    focused = next;
    listeners.forEach((notify) => notify());
}

export function resetRouter(): void {
    steps.length = 0;
    params = {};
    focused = true;
}

const go = (how: string) => (target: Target) => {
    steps.push(typeof target === 'string'
        ? { how, to: target, params: {} }
        : { how, to: target.pathname, params: target.params ?? {} });
};

export const router = { push: go('push'), replace: go('replace'), navigate: go('navigate'), back: () => go('back')('') };

const listen = (notify: () => void) => { listeners.add(notify); return () => { listeners.delete(notify); }; };

export const useLocalSearchParams = (): Params => useSyncExternalStore(listen, () => params);

const navigation = { isFocused: () => true, addListener: () => () => undefined, dispatch: () => undefined };
export const useNavigation = () => navigation;
export const useFocusEffect = (effect: () => void | (() => void)) => {
    const isFocused = useSyncExternalStore(listen, () => focused);
    useEffect(() => (isFocused ? effect() : undefined), [effect, isFocused]);
};
