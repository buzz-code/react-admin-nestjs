import { useStore } from 'react-admin';

export interface ObjectStore<T> {
    value: T | null;
    set: (value: T) => void;
    clear: () => void;
}

export const useObjectStore = <T = unknown>(storeKey: string): ObjectStore<T> => {
    const [value, setValue] = useStore<T | null>(storeKey, null);

    const set = (nextValue: T) => {
        setValue(nextValue);
    };

    const clear = () => {
        setValue(null);
    };

    return {
        value,
        set,
        clear,
    };
};
