export type TeeColor = 'white' | 'yellow' | 'blue' | 'red';
export const TEES: readonly TeeColor[] = ['white', 'yellow', 'blue', 'red'];
export const TEE_LABEL: Record<TeeColor, string> = {
  white: 'Blancas',
  yellow: 'Amarillas',
  blue: 'Azules',
  red: 'Rojas',
};

export type RatingKey = `cr_${TeeColor}` | `slope_${TeeColor}`;
export type DistanceKey = `distance_${TeeColor}`;

export interface Course extends Record<RatingKey, number | null> {
  id: string;
  name: string;
  city: string | null;
  province: string | null;
  country: string | null;
  holes_count: 9 | 18;
  par_total: number | null;
  is_published: boolean;
  created_at?: string;
}

export type CourseInput = Omit<Course, 'id' | 'created_at'>;

export interface Hole extends Record<DistanceKey, number | null> {
  id: string;
  course_id: string;
  hole_number: number;
  par: number;
  handicap_index: number;
  tee_lat: number | null;
  tee_lng: number | null;
  green_lat: number | null;
  green_lng: number | null;
  plan_image_url: string | null;
}

/** Hoyo a guardar: sin `id` => se inserta; con `id` => se actualiza. */
export type HoleInput = Omit<Hole, 'id' | 'course_id'> & { id?: string };
