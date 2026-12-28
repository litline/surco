import { Pipe, PipeTransform } from '@angular/core';

/** `1975 · 7 canciones`: only what there is */
@Pipe({ name: 'join' })
export class JoinPipe implements PipeTransform {
    public transform(parts: (string | null | undefined)[]): string {
        return parts.filter(Boolean).join(' · ');
    }
}
