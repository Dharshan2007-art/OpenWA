import { renderTemplate } from '../../common/utils/template-render';

describe('bulk personalization placeholders', () => {
  it('replaces {{name}} and {{phone}} independently per recipient', () => {
    const template = 'Hello {{name}}, we will reach you at {{phone}}.';
    const arun = renderTemplate(template, { name: 'Arun', phone: '9162812345678' });
    const globex = renderTemplate(template, { name: 'Globex', phone: '919876543210' });
    expect(arun).toContain('Hello Arun');
    expect(arun).toContain('9162812345678');
    expect(globex).toContain('Hello Globex');
    expect(globex).toContain('919876543210');
    expect(arun).not.toEqual(globex);
  });

  it('uses a safe fallback when name is missing and still fills phone', () => {
    expect(renderTemplate('Hi {{name}}', { name: 'there', phone: '919876543210' })).toBe('Hi there');
    expect(renderTemplate('Reach {{phone}}', { phone: '919876543210' })).toBe('Reach 919876543210');
  });

  it('personalizes media captions the same way as text bodies', () => {
    const caption = 'Welcome {{name}} ({{phone}})';
    expect(renderTemplate(caption, { name: 'Karthik', phone: '919876543211' })).toBe(
      'Welcome Karthik (919876543211)',
    );
  });

  it('leaves phone-only bulk text unchanged when no placeholders are present', () => {
    expect(renderTemplate('Welcome to AJ Academy!', {})).toBe('Welcome to AJ Academy!');
  });
});
