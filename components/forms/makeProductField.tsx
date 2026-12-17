'use client';
import ProductField from './ProductField';
import type {ProductFieldProps} from './ProductField';
import type {FieldConfig,FieldValues,Recipe} from '../../types/workspace';
export function fieldVisible(field:FieldConfig,values:FieldValues){return !field.visibleWhen||Object.is(values[field.visibleWhen.fieldId],field.visibleWhen.equals)}
export function makeProductField(platform:Pick<Recipe,'id'>,field:FieldConfig,props:Omit<ProductFieldProps,'field'>){return <ProductField {...props} field={field} key={`${platform.id}:${field.id}`}/>}
