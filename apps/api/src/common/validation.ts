import { ValidationError, ValidationPipe } from '@nestjs/common';
import { AppException } from './errors/app-exception';

interface FieldIssue {
  field: string;
  messages: string[];
}

function flatten(errors: ValidationError[], prefix = ''): FieldIssue[] {
  return errors.flatMap((error) => {
    const field = prefix ? `${prefix}.${error.property}` : error.property;
    const own = error.constraints ? [{ field, messages: Object.values(error.constraints) }] : [];
    return [...own, ...flatten(error.children ?? [], field)];
  });
}

export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors) =>
      new AppException(400, 'VALIDATION_FAILED', 'The request is not valid', flatten(errors)),
  });
}
