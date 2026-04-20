import { CommonModule } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';

import { CardModule } from 'primeng/card';

type PlaceholderVm = {
  title: string;
  subtitle: string;
  icon: string;
  items: string[];
};

@Component({
  selector: 'app-module-placeholder-page',
  standalone: true,
  imports: [CommonModule, CardModule],
  templateUrl: './module-placeholder-page.html',
  styleUrl: './module-placeholder-page.css',
})
export class ModulePlaceholderPage {
  private route = inject(ActivatedRoute);

  private readonly vm = toSignal(
    this.route.data.pipe(
      map(
        (data): PlaceholderVm => ({
          title: (data['title'] as string) || 'Modulo in preparazione',
          subtitle: (data['subtitle'] as string) || 'Roadmap funzionale in definizione',
          icon: (data['icon'] as string) || 'pi-box',
          items: (data['items'] as string[]) || [],
        }),
      ),
    ),
    {
      initialValue: {
        title: 'Modulo in preparazione',
        subtitle: 'Roadmap funzionale in definizione',
        icon: 'pi-box',
        items: [],
      },
    },
  );

  readonly title = computed(() => this.vm().title);
  readonly subtitle = computed(() => this.vm().subtitle);
  readonly icon = computed(() => this.vm().icon);
  readonly items = computed(() => this.vm().items);
}
