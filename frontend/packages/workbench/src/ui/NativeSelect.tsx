import React, { forwardRef } from 'react';
import type { ComponentProps } from 'react';

/**
 * shadcn/ui Native Select, adapted to the host's CSS tokens and native picker.
 * https://ui.shadcn.com/docs/components/radix/native-select (MIT)
 * The browser owns focus, form validation, change events and mobile selection.
 */
export const NativeSelect = forwardRef<HTMLSelectElement, Omit<ComponentProps<'select'>, 'size'> & { size?: 'default' | 'sm' }>(
  function NativeSelect({ className = '', size = 'default', ...props }, ref) {
    return <select {...props} ref={ref} data-slot="native-select" data-size={size} className={`moo-native-select ${className}`.trim()} />;
  },
);

export function NativeSelectOption(props: ComponentProps<'option'>) {
  return <option data-slot="native-select-option" {...props} />;
}

export function NativeSelectOptGroup(props: ComponentProps<'optgroup'>) {
  return <optgroup data-slot="native-select-optgroup" {...props} />;
}
