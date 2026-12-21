import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

@Component({
  selector: 'app-home',
  templateUrl: './home.html',
})
export class Home {
  readonly forbidden = inject(ActivatedRoute).snapshot.queryParamMap.get('reason') === 'forbidden';
}
