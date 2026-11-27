import { SystemErrorCodes } from '../../../../common/constants/error-codes.js';
import { AppError } from '../../../../common/errors/app.error.js';

export const IMPORT_TEMPLATE_TYPES = ['STUDENTS', 'PASSENGERS', 'STOPS', 'ROUTES', 'VEHICLES', 'DEVICES'] as const;
export type ImportTemplateType = (typeof IMPORT_TEMPLATE_TYPES)[number];

export const IMPORT_TEMPLATES: Record<ImportTemplateType, string> = {
  STUDENTS:
    'admission_no,first_name,last_name,class,section,guardian_name,guardian_phone,relation,pickup_route_code,pickup_stop_name,drop_route_code,drop_stop_name\n',
  PASSENGERS:
    'employee_id,first_name,last_name,guardian_name,guardian_phone,relation,pickup_route_code,pickup_stop_name,drop_route_code,drop_stop_name\n',
  STOPS: 'school_code,name,lat,lng,radius_m,address\n',
  ROUTES: 'school_code,code,name,days_of_week,stop_code,sequence,scheduled_time\n',
  VEHICLES: 'registration_number,school_code,type,seating_capacity,fuel\n',
  DEVICES: 'imei,protocol,model,sim_number\n',
};

export function resolveImportTemplate(type: string) {
  const key = type.toUpperCase();
  if (!IMPORT_TEMPLATE_TYPES.includes(key as ImportTemplateType)) {
    throw AppError.notFound(SystemErrorCodes.IMPORT_TYPE_UNKNOWN, 'Unknown import type');
  }
  return {
    type: key,
    filename: `${key.toLowerCase()}-template.csv`,
    csv: IMPORT_TEMPLATES[key as ImportTemplateType],
  };
}
