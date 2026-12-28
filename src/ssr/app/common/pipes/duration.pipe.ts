import { Pipe, PipeTransform } from '@angular/core';

import { formatDuration } from '../functions/format-duration.function';

@Pipe({ name: 'duration' })
export class DurationPipe implements PipeTransform {
    public transform(seconds?: number): string {
        return seconds === undefined ? '' : formatDuration(seconds);
    }
}
