/**
 * WPZylos MCP — WooCommerce Development Tools.
 *
 * Development-time tools for building WooCommerce extensions using the WPZylos framework.
 * NOT a runtime API connector — these help scaffold, inspect, and validate WooCommerce code.
 *
 * Covers:
 * - WooCommerce hook reference (actions & filters)
 * - Payment Gateway scaffolding
 * - Shipping Method scaffolding
 * - Product Type scaffolding
 * - WooCommerce REST API extension scaffolding
 * - Template override management
 * - WooCommerce integration validation
 * - Email class scaffolding
 * - Widget scaffolding
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { readFile } from 'fs/promises';
import { resolve, relative, join } from 'path';
import fg from 'fast-glob';

// ─────────────────────────────────────────────────────────────────────────────
// WooCommerce Hook Knowledge Base
// ─────────────────────────────────────────────────────────────────────────────

const WOOCOMMERCE_HOOKS: {
  name: string;
  type: 'action' | 'filter';
  category: string;
  description: string;
  params: string;
  since: string;
}[] = [
  // ── Cart (15) ──
  { name: 'woocommerce_add_to_cart', type: 'action', category: 'cart', description: 'Fired when an item is added to the cart', params: '$cart_item_key, $product_id, $quantity, $variation_id, $variation, $cart_item_data', since: '2.0' },
  { name: 'woocommerce_cart_updated', type: 'action', category: 'cart', description: 'Fired when the cart is updated', params: '', since: '2.0' },
  { name: 'woocommerce_before_cart', type: 'action', category: 'cart', description: 'Before cart table on cart page', params: '', since: '1.0' },
  { name: 'woocommerce_after_cart', type: 'action', category: 'cart', description: 'After cart table on cart page', params: '', since: '1.0' },
  { name: 'woocommerce_cart_calculate_fees', type: 'action', category: 'cart', description: 'Fired during fee calculation — use to add custom fees', params: '$cart', since: '2.0' },
  { name: 'woocommerce_cart_item_price', type: 'filter', category: 'cart', description: 'Filter the displayed price of a cart item', params: '$price, $cart_item, $cart_item_key', since: '2.1' },
  { name: 'woocommerce_cart_item_quantity', type: 'filter', category: 'cart', description: 'Filter the quantity input of a cart item', params: '$product_quantity, $cart_item_key, $cart_item', since: '2.1' },
  { name: 'woocommerce_cart_contents_count', type: 'filter', category: 'cart', description: 'Filter the cart item count', params: '$count', since: '2.0' },
  { name: 'woocommerce_cart_item_removed', type: 'action', category: 'cart', description: 'Item removed from cart', params: '$cart_item_key, $cart', since: '2.3' },
  { name: 'woocommerce_cart_item_subtotal', type: 'filter', category: 'cart', description: 'Filter cart item subtotal display', params: '$subtotal, $cart_item, $cart_item_key', since: '2.1' },
  { name: 'woocommerce_before_calculate_totals', type: 'action', category: 'cart', description: 'Before cart totals are calculated — modify prices here', params: '$cart', since: '2.0' },
  { name: 'woocommerce_after_calculate_totals', type: 'action', category: 'cart', description: 'After cart totals calculated', params: '$cart', since: '3.2' },
  { name: 'woocommerce_cart_loaded_from_session', type: 'action', category: 'cart', description: 'Cart loaded from session data', params: '$cart', since: '2.0' },
  { name: 'woocommerce_applied_coupon', type: 'action', category: 'cart', description: 'A coupon has been applied to the cart', params: '$coupon_code', since: '3.0' },
  { name: 'woocommerce_add_to_cart_validation', type: 'filter', category: 'cart', description: 'Validate before adding to cart — return false to prevent', params: '$passed, $product_id, $quantity', since: '2.0' },

  // ── Checkout (14) ──
  { name: 'woocommerce_before_checkout_form', type: 'action', category: 'checkout', description: 'Before the checkout form', params: '$checkout', since: '1.0' },
  { name: 'woocommerce_after_checkout_form', type: 'action', category: 'checkout', description: 'After the checkout form', params: '$checkout', since: '1.0' },
  { name: 'woocommerce_checkout_process', type: 'action', category: 'checkout', description: 'Process the checkout — add custom validation here', params: '', since: '1.0' },
  { name: 'woocommerce_checkout_order_processed', type: 'action', category: 'checkout', description: 'Order has been created from checkout', params: '$order_id, $posted_data, $order', since: '3.0' },
  { name: 'woocommerce_checkout_fields', type: 'filter', category: 'checkout', description: 'Filter all checkout fields', params: '$fields', since: '1.0' },
  { name: 'woocommerce_checkout_update_order_meta', type: 'action', category: 'checkout', description: 'Save custom checkout field data to order meta', params: '$order_id, $posted_data', since: '2.0' },
  { name: 'woocommerce_before_checkout_billing_form', type: 'action', category: 'checkout', description: 'Before billing fields in checkout', params: '$checkout', since: '2.0' },
  { name: 'woocommerce_after_checkout_billing_form', type: 'action', category: 'checkout', description: 'After billing fields', params: '$checkout', since: '2.0' },
  { name: 'woocommerce_before_checkout_shipping_form', type: 'action', category: 'checkout', description: 'Before shipping fields', params: '$checkout', since: '2.0' },
  { name: 'woocommerce_after_checkout_shipping_form', type: 'action', category: 'checkout', description: 'After shipping fields', params: '$checkout', since: '2.0' },
  { name: 'woocommerce_review_order_before_payment', type: 'action', category: 'checkout', description: 'Before payment section in checkout', params: '', since: '2.1' },
  { name: 'woocommerce_checkout_create_order', type: 'action', category: 'checkout', description: 'When order object is being created', params: '$order, $data', since: '3.0' },
  { name: 'woocommerce_checkout_order_created', type: 'action', category: 'checkout', description: 'After order is created and saved', params: '$order', since: '6.3' },
  { name: 'woocommerce_after_checkout_validation', type: 'action', category: 'checkout', description: 'After checkout field validation', params: '$data, $errors', since: '3.0' },

  // ── Orders (16) ──
  { name: 'woocommerce_new_order', type: 'action', category: 'orders', description: 'Fired when a new order is created', params: '$order_id, $order', since: '1.0' },
  { name: 'woocommerce_order_status_changed', type: 'action', category: 'orders', description: 'Fired when order status changes', params: '$order_id, $old_status, $new_status, $order', since: '1.0' },
  { name: 'woocommerce_payment_complete', type: 'action', category: 'orders', description: 'Fired after payment is completed', params: '$order_id', since: '1.0' },
  { name: 'woocommerce_thankyou', type: 'action', category: 'orders', description: 'Thank you page — order received', params: '$order_id', since: '1.0' },
  { name: 'woocommerce_order_status_{status}', type: 'action', category: 'orders', description: 'Fired for specific status transitions (e.g., woocommerce_order_status_completed)', params: '$order_id, $order', since: '1.0' },
  { name: 'woocommerce_order_status_{from}_to_{to}', type: 'action', category: 'orders', description: 'Specific transition (e.g., pending_to_processing)', params: '$order_id, $order', since: '3.3' },
  { name: 'woocommerce_order_refunded', type: 'action', category: 'orders', description: 'Order has been refunded', params: '$order_id, $refund_id', since: '2.2' },
  { name: 'woocommerce_order_partially_refunded', type: 'action', category: 'orders', description: 'Order partially refunded', params: '$order_id, $refund_id', since: '2.4' },
  { name: 'woocommerce_before_order_notes', type: 'action', category: 'orders', description: 'Before order notes field', params: '$checkout', since: '2.0' },
  { name: 'woocommerce_after_order_notes', type: 'action', category: 'orders', description: 'After order notes field', params: '$checkout', since: '2.0' },
  { name: 'woocommerce_order_note_added', type: 'action', category: 'orders', description: 'Note added to order', params: '$comment_id, $order', since: '4.4' },
  { name: 'woocommerce_order_item_quantity', type: 'filter', category: 'orders', description: 'Filter quantity when adding order item', params: '$quantity, $order, $item', since: '3.0' },
  { name: 'woocommerce_hidden_order_itemmeta', type: 'filter', category: 'orders', description: 'Hide meta keys from order item display', params: '$hidden_meta', since: '2.0' },
  { name: 'woocommerce_order_get_total', type: 'filter', category: 'orders', description: 'Filter order total', params: '$total, $order', since: '3.0' },
  { name: 'woocommerce_order_fully_refunded', type: 'action', category: 'orders', description: 'Order fully refunded', params: '$order_id, $refund_id', since: '2.7' },
  { name: 'woocommerce_cancelled_order', type: 'action', category: 'orders', description: 'Order cancelled', params: '$order_id', since: '2.2' },

  // ── Products (18) ──
  { name: 'woocommerce_before_single_product', type: 'action', category: 'products', description: 'Before single product page content', params: '', since: '1.0' },
  { name: 'woocommerce_after_single_product', type: 'action', category: 'products', description: 'After single product page content', params: '', since: '1.0' },
  { name: 'woocommerce_single_product_summary', type: 'action', category: 'products', description: 'Single product summary area', params: '', since: '1.0' },
  { name: 'woocommerce_before_shop_loop', type: 'action', category: 'products', description: 'Before the product loop on shop/archive pages', params: '', since: '1.0' },
  { name: 'woocommerce_after_shop_loop', type: 'action', category: 'products', description: 'After the product loop', params: '', since: '1.0' },
  { name: 'woocommerce_product_get_price', type: 'filter', category: 'products', description: 'Filter the product price', params: '$price, $product', since: '3.0' },
  { name: 'woocommerce_product_get_regular_price', type: 'filter', category: 'products', description: 'Filter the regular price', params: '$price, $product', since: '3.0' },
  { name: 'woocommerce_product_get_sale_price', type: 'filter', category: 'products', description: 'Filter the sale price', params: '$price, $product', since: '3.0' },
  { name: 'woocommerce_product_data_tabs', type: 'filter', category: 'products', description: 'Add custom tabs to product data metabox (admin)', params: '$tabs', since: '2.0' },
  { name: 'woocommerce_product_data_panels', type: 'action', category: 'products', description: 'Content for custom product data panels (admin)', params: '', since: '2.0' },
  { name: 'woocommerce_process_product_meta', type: 'action', category: 'products', description: 'Save custom product meta fields (admin)', params: '$post_id', since: '1.0' },
  { name: 'woocommerce_product_is_visible', type: 'filter', category: 'products', description: 'Filter product visibility', params: '$visible, $product_id', since: '2.0' },
  { name: 'woocommerce_product_class', type: 'filter', category: 'products', description: 'Filter product class mapping by type', params: '$classname, $product_type, $class, $product_id', since: '3.0' },
  { name: 'woocommerce_product_type_options', type: 'filter', category: 'products', description: 'Add product type options (virtual, downloadable)', params: '$options', since: '2.0' },
  { name: 'woocommerce_product_options_general_product_data', type: 'action', category: 'products', description: 'Product general data panel fields', params: '', since: '1.0' },
  { name: 'woocommerce_after_shop_loop_item', type: 'action', category: 'products', description: 'After each product in loop', params: '', since: '1.0' },
  { name: 'woocommerce_before_shop_loop_item_title', type: 'action', category: 'products', description: 'Before product title in loop', params: '', since: '1.0' },
  { name: 'woocommerce_after_shop_loop_item_title', type: 'action', category: 'products', description: 'After product title in loop', params: '', since: '1.0' },

  // ── Payment (6) ──
  { name: 'woocommerce_payment_gateways', type: 'filter', category: 'payment', description: 'Register a custom payment gateway', params: '$gateways', since: '1.0' },
  { name: 'woocommerce_available_payment_gateways', type: 'filter', category: 'payment', description: 'Filter which payment gateways are available', params: '$available_gateways', since: '1.0' },
  { name: 'woocommerce_payment_complete_order_status', type: 'filter', category: 'payment', description: 'Filter order status after payment', params: '$status, $order_id, $order', since: '3.0' },
  { name: 'woocommerce_credit_card_form_start', type: 'action', category: 'payment', description: 'Before credit card form fields', params: '$gateway_id', since: '2.6' },
  { name: 'woocommerce_credit_card_form_end', type: 'action', category: 'payment', description: 'After credit card form fields', params: '$gateway_id', since: '2.6' },
  { name: 'woocommerce_receipt_{gateway_id}', type: 'action', category: 'payment', description: 'Payment receipt page for gateway', params: '$order_id', since: '1.0' },

  // ── Shipping (6) ──
  { name: 'woocommerce_shipping_methods', type: 'filter', category: 'shipping', description: 'Register a custom shipping method', params: '$methods', since: '2.6' },
  { name: 'woocommerce_package_rates', type: 'filter', category: 'shipping', description: 'Filter shipping rates for a package', params: '$rates, $package', since: '2.1' },
  { name: 'woocommerce_shipping_zone_method_added', type: 'action', category: 'shipping', description: 'Shipping method added to zone', params: '$instance_id, $type, $zone_id', since: '3.0' },
  { name: 'woocommerce_after_shipping_rate', type: 'action', category: 'shipping', description: 'After shipping rate display', params: '$method, $index', since: '2.6' },
  { name: 'woocommerce_shipping_free_shipping_is_available', type: 'filter', category: 'shipping', description: 'Filter free shipping availability', params: '$is_available, $package, $method', since: '2.6' },
  { name: 'woocommerce_calculate_shipping', type: 'action', category: 'shipping', description: 'Calculate shipping for each package', params: '', since: '1.0' },

  // ── Email (8) ──
  { name: 'woocommerce_email_classes', type: 'filter', category: 'email', description: 'Register custom email classes', params: '$email_classes', since: '1.0' },
  { name: 'woocommerce_email_before_order_table', type: 'action', category: 'email', description: 'Before order details table in emails', params: '$order, $sent_to_admin, $plain_text, $email', since: '2.0' },
  { name: 'woocommerce_email_after_order_table', type: 'action', category: 'email', description: 'After order details table in emails', params: '$order, $sent_to_admin, $plain_text, $email', since: '2.0' },
  { name: 'woocommerce_email_order_details', type: 'action', category: 'email', description: 'Output order details in email', params: '$order, $sent_to_admin, $plain_text, $email', since: '2.5' },
  { name: 'woocommerce_email_customer_details', type: 'action', category: 'email', description: 'Output customer details in email', params: '$order, $sent_to_admin, $plain_text, $email', since: '2.5' },
  { name: 'woocommerce_email_header', type: 'action', category: 'email', description: 'Email header template', params: '$email_heading, $email', since: '2.0' },
  { name: 'woocommerce_email_footer', type: 'action', category: 'email', description: 'Email footer template', params: '$email', since: '2.0' },
  { name: 'woocommerce_email_styles', type: 'filter', category: 'email', description: 'Filter email CSS styles', params: '$css, $email', since: '2.3' },

  // ── Admin (10) ──
  { name: 'woocommerce_admin_order_data_after_billing_address', type: 'action', category: 'admin', description: 'After billing address on admin order page', params: '$order', since: '2.0' },
  { name: 'woocommerce_admin_order_data_after_shipping_address', type: 'action', category: 'admin', description: 'After shipping address on admin order page', params: '$order', since: '2.0' },
  { name: 'woocommerce_settings_tabs_array', type: 'filter', category: 'admin', description: 'Add custom WooCommerce settings tab', params: '$tabs', since: '1.0' },
  { name: 'woocommerce_get_settings_pages', type: 'filter', category: 'admin', description: 'Register custom settings pages', params: '$settings', since: '2.2' },
  { name: 'woocommerce_admin_order_data_after_order_details', type: 'action', category: 'admin', description: 'After order details on admin page', params: '$order', since: '2.6' },
  { name: 'woocommerce_admin_order_actions', type: 'filter', category: 'admin', description: 'Filter order actions buttons', params: '$actions, $order', since: '3.3' },
  { name: 'woocommerce_product_write_panel_tabs', type: 'action', category: 'admin', description: 'Product write panel tabs (deprecated — use product_data_tabs)', params: '', since: '1.0' },
  { name: 'woocommerce_admin_order_item_headers', type: 'action', category: 'admin', description: 'Order items table header (admin)', params: '$order', since: '2.6' },
  { name: 'woocommerce_admin_order_totals_after_total', type: 'action', category: 'admin', description: 'After order totals on admin page', params: '$order_id', since: '2.6' },
  { name: 'manage_edit-shop_order_columns', type: 'filter', category: 'admin', description: 'Add columns to orders list table', params: '$columns', since: '1.0' },

  // ── REST API (8) ──
  { name: 'woocommerce_rest_api_get_rest_namespaces', type: 'filter', category: 'rest-api', description: 'Register custom REST API namespaces', params: '$namespaces', since: '3.6' },
  { name: 'woocommerce_rest_prepare_product_object', type: 'filter', category: 'rest-api', description: 'Filter product data before REST response', params: '$response, $product, $request', since: '3.0' },
  { name: 'woocommerce_rest_prepare_shop_order_object', type: 'filter', category: 'rest-api', description: 'Filter order data before REST response', params: '$response, $order, $request', since: '3.0' },
  { name: 'woocommerce_rest_prepare_customer', type: 'filter', category: 'rest-api', description: 'Filter customer data before REST response', params: '$response, $customer, $request', since: '3.0' },
  { name: 'woocommerce_rest_prepare_shop_coupon_object', type: 'filter', category: 'rest-api', description: 'Filter coupon data before REST response', params: '$response, $coupon, $request', since: '3.0' },
  { name: 'woocommerce_rest_check_permissions', type: 'filter', category: 'rest-api', description: 'Filter REST API permission checks', params: '$permission, $context, $object_id, $post_type', since: '3.0' },
  { name: 'woocommerce_rest_insert_product_object', type: 'action', category: 'rest-api', description: 'After product created/updated via REST', params: '$product, $request, $creating', since: '3.0' },
  { name: 'woocommerce_rest_insert_shop_order_object', type: 'action', category: 'rest-api', description: 'After order created/updated via REST', params: '$order, $request, $creating', since: '3.0' },

  // ── Lifecycle (6) ──
  { name: 'woocommerce_loaded', type: 'action', category: 'lifecycle', description: 'WooCommerce is fully loaded', params: '', since: '2.0' },
  { name: 'woocommerce_init', type: 'action', category: 'lifecycle', description: 'WooCommerce initialization', params: '', since: '1.0' },
  { name: 'before_woocommerce_init', type: 'action', category: 'lifecycle', description: 'Before WooCommerce initializes — declare HPOS/feature compatibility here', params: '', since: '1.0' },
  { name: 'woocommerce_after_register_post_type', type: 'action', category: 'lifecycle', description: 'After WC post types registered', params: '', since: '2.0' },
  { name: 'woocommerce_after_register_taxonomy', type: 'action', category: 'lifecycle', description: 'After WC taxonomies registered', params: '', since: '2.0' },
  { name: 'woocommerce_install', type: 'action', category: 'lifecycle', description: 'WooCommerce installed or updated', params: '', since: '3.2' },

  // ── Coupons (8) ──
  { name: 'woocommerce_coupon_options', type: 'action', category: 'coupons', description: 'Coupon general options panel', params: '$coupon_id, $coupon', since: '2.0' },
  { name: 'woocommerce_coupon_options_save', type: 'action', category: 'coupons', description: 'Save custom coupon data', params: '$coupon_id, $coupon', since: '3.0' },
  { name: 'woocommerce_coupon_is_valid', type: 'filter', category: 'coupons', description: 'Validate if coupon can be applied', params: '$valid, $coupon, $discounts', since: '3.2' },
  { name: 'woocommerce_coupon_get_discount_amount', type: 'filter', category: 'coupons', description: 'Filter coupon discount amount', params: '$discount, $discounting_amount, $cart_item, $single, $coupon', since: '3.0' },
  { name: 'woocommerce_coupon_discount_types', type: 'filter', category: 'coupons', description: 'Register custom discount types', params: '$discount_types', since: '2.0' },
  { name: 'woocommerce_removed_coupon', type: 'action', category: 'coupons', description: 'Coupon removed from cart', params: '$coupon_code', since: '3.0' },
  { name: 'woocommerce_coupon_loaded', type: 'action', category: 'coupons', description: 'Coupon object loaded', params: '$coupon', since: '3.0' },
  { name: 'woocommerce_new_coupon', type: 'action', category: 'coupons', description: 'New coupon created', params: '$coupon_id, $coupon', since: '3.0' },

  // ── Tax (5) ──
  { name: 'woocommerce_tax_rate_added', type: 'action', category: 'tax', description: 'Tax rate added', params: '$tax_rate_id, $tax_rate', since: '2.3' },
  { name: 'woocommerce_tax_rate_deleted', type: 'action', category: 'tax', description: 'Tax rate deleted', params: '$tax_rate_id', since: '2.3' },
  { name: 'woocommerce_matched_tax_rates', type: 'filter', category: 'tax', description: 'Filter matched tax rates', params: '$matched_rates, $country, $state, $postcode, $city, $tax_class', since: '2.6' },
  { name: 'woocommerce_calc_tax', type: 'filter', category: 'tax', description: 'Filter calculated tax', params: '$taxes, $price, $rates, $price_includes_tax, $suppress_rounding', since: '2.0' },
  { name: 'woocommerce_get_tax_location', type: 'filter', category: 'tax', description: 'Filter tax location for calculations', params: '$location, $tax_class, $customer', since: '3.0' },

  // ── My Account (8) ──
  { name: 'woocommerce_account_dashboard', type: 'action', category: 'account', description: 'My account dashboard content', params: '', since: '2.6' },
  { name: 'woocommerce_before_account_orders', type: 'action', category: 'account', description: 'Before orders table on my account', params: '$has_orders', since: '2.6' },
  { name: 'woocommerce_after_account_orders', type: 'action', category: 'account', description: 'After orders table on my account', params: '$has_orders', since: '2.6' },
  { name: 'woocommerce_save_account_details', type: 'action', category: 'account', description: 'Save my account details', params: '$user_id', since: '2.6' },
  { name: 'woocommerce_account_menu_items', type: 'filter', category: 'account', description: 'Filter my account menu items', params: '$items, $endpoints', since: '2.6' },
  { name: 'woocommerce_account_menu_item_classes', type: 'filter', category: 'account', description: 'Filter CSS classes for account menu items', params: '$classes, $endpoint', since: '3.3' },
  { name: 'woocommerce_register_form', type: 'action', category: 'account', description: 'After registration form fields', params: '', since: '2.0' },
  { name: 'woocommerce_created_customer', type: 'action', category: 'account', description: 'New customer created', params: '$customer_id, $new_customer_data, $password_generated', since: '2.0' },

  // ── Templates (8) ──
  { name: 'woocommerce_before_template_part', type: 'action', category: 'template', description: 'Before a template part is loaded', params: '$template_name, $template_path, $located, $args', since: '2.1' },
  { name: 'woocommerce_after_template_part', type: 'action', category: 'template', description: 'After a template part is loaded', params: '$template_name, $template_path, $located, $args', since: '2.1' },
  { name: 'woocommerce_locate_template', type: 'filter', category: 'template', description: 'Filter template file location', params: '$template, $template_name, $template_path', since: '2.2' },
  { name: 'wc_get_template_part', type: 'filter', category: 'template', description: 'Filter template part', params: '$template, $slug, $name', since: '1.5' },
  { name: 'woocommerce_before_main_content', type: 'action', category: 'template', description: 'Before main WC content wrapper', params: '', since: '1.0' },
  { name: 'woocommerce_after_main_content', type: 'action', category: 'template', description: 'After main WC content wrapper', params: '', since: '1.0' },
  { name: 'woocommerce_sidebar', type: 'action', category: 'template', description: 'WooCommerce sidebar', params: '', since: '1.0' },
  { name: 'woocommerce_breadcrumb', type: 'action', category: 'template', description: 'Breadcrumb output', params: '', since: '2.3' },

  // ── Stock (6) ──
  { name: 'woocommerce_reduce_order_stock', type: 'action', category: 'stock', description: 'After stock reduced for order', params: '$order', since: '3.0' },
  { name: 'woocommerce_restore_order_stock', type: 'action', category: 'stock', description: 'After stock restored for cancelled order', params: '$order', since: '3.0' },
  { name: 'woocommerce_product_set_stock', type: 'action', category: 'stock', description: 'Product stock quantity changed', params: '$product', since: '3.0' },
  { name: 'woocommerce_variation_set_stock', type: 'action', category: 'stock', description: 'Variation stock changed', params: '$variation', since: '3.0' },
  { name: 'woocommerce_low_stock', type: 'action', category: 'stock', description: 'Product reached low stock threshold', params: '$product', since: '1.0' },
  { name: 'woocommerce_no_stock', type: 'action', category: 'stock', description: 'Product is out of stock', params: '$product', since: '1.0' },

  // ── Reports (4) ──
  { name: 'woocommerce_reports_tabs', type: 'filter', category: 'reports', description: 'Add custom report tabs', params: '$tabs', since: '2.1' },
  { name: 'woocommerce_reports_charts', type: 'filter', category: 'reports', description: 'Filter report charts', params: '$charts', since: '2.1' },
  { name: 'woocommerce_admin_reports', type: 'filter', category: 'reports', description: 'Filter admin reports', params: '$reports', since: '2.1' },
  { name: 'woocommerce_analytics_report_menu_items', type: 'filter', category: 'reports', description: 'Add custom WC Analytics menu items', params: '$report_pages', since: '4.0' },
];

/**
 * Register all WooCommerce development tools.
 */
export function registerWooCommerceTools(server: McpServer, frameworkRoot: string): void {

  // ═══════════════════════════════════════════════════════════════════════════
  // woo_search_hooks — WooCommerce hook reference
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'woo_search_hooks',
    'Search the WooCommerce hook knowledge base. Find actions and filters by name, category, or keyword. Categories: cart, checkout, orders, products, payment, shipping, email, admin, rest-api, lifecycle.',
    {
      query: z.string().optional().describe('Search term (hook name or keyword)'),
      category: z.string().optional().describe('Filter by category: cart, checkout, orders, products, payment, shipping, email, admin, rest-api, lifecycle'),
      type: z.enum(['action', 'filter', 'all']).optional().describe('Hook type (default: all)'),
    },
    async ({ query, category, type }) => {
      let results = [...WOOCOMMERCE_HOOKS];

      if (category) {
        results = results.filter((h) => h.category === category);
      }

      if (type && type !== 'all') {
        results = results.filter((h) => h.type === type);
      }

      if (query) {
        const q = query.toLowerCase();
        results = results.filter((h) =>
          h.name.toLowerCase().includes(q) ||
          h.description.toLowerCase().includes(q) ||
          h.category.toLowerCase().includes(q)
        );
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            query: query || null,
            category: category || 'all',
            hookType: type || 'all',
            resultCount: results.length,
            hooks: results.map((h) => ({
              name: h.name,
              type: h.type,
              category: h.category,
              description: h.description,
              params: h.params,
              since: h.since,
              usage: h.type === 'action'
                ? `$hooks->wpAction('${h.name}', [$this, 'methodName']);`
                : `$hooks->wpFilter('${h.name}', [$this, 'methodName']);`,
            })),
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // woo_scaffold_payment_gateway — Payment Gateway scaffolding
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'woo_scaffold_payment_gateway',
    'Generate a WooCommerce Payment Gateway class, ServiceProvider, and registration hook. Includes all required methods: init_form_fields(), process_payment(), admin panel setup.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      gatewayName: z.string().describe('Gateway name in PascalCase (e.g., "StripeGateway")'),
      gatewayId: z.string().describe('Gateway ID slug (e.g., "my_stripe")'),
      title: z.string().describe('Gateway display title (e.g., "Credit Card (Stripe)")'),
      description: z.string().optional().describe('Gateway description'),
    },
    async ({ rootNamespace, gatewayName, gatewayId, title, description }) => {
      const desc = description || `Pay with ${title}`;

      const gatewayCode = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\WooCommerce\\Gateways;

use WC_Payment_Gateway;

/**
 * ${gatewayName} — Custom WooCommerce Payment Gateway.
 *
 * @package ${rootNamespace}
 */
class ${gatewayName} extends WC_Payment_Gateway
{
    /**
     * Constructor.
     */
    public function __construct()
    {
        $this->id                 = '${gatewayId}';
        $this->icon               = ''; // URL to gateway icon
        $this->has_fields         = false;
        $this->method_title       = '${title}';
        $this->method_description = '${desc}';

        // Supported features.
        $this->supports = [
            'products',
            'refunds',
        ];

        // Load settings.
        $this->init_form_fields();
        $this->init_settings();

        // User-facing settings.
        $this->title       = $this->get_option('title');
        $this->description = $this->get_option('description');
        $this->enabled     = $this->get_option('enabled');

        // Save admin settings.
        add_action('woocommerce_update_options_payment_gateways_' . $this->id, [$this, 'process_admin_options']);
    }

    /**
     * Admin settings fields.
     */
    public function init_form_fields(): void
    {
        $this->form_fields = [
            'enabled' => [
                'title'   => __('Enable/Disable', '${gatewayId}'),
                'type'    => 'checkbox',
                'label'   => __('Enable ${title}', '${gatewayId}'),
                'default' => 'no',
            ],
            'title' => [
                'title'       => __('Title', '${gatewayId}'),
                'type'        => 'text',
                'description' => __('Payment method title shown at checkout.', '${gatewayId}'),
                'default'     => '${title}',
                'desc_tip'    => true,
            ],
            'description' => [
                'title'       => __('Description', '${gatewayId}'),
                'type'        => 'textarea',
                'description' => __('Payment method description shown at checkout.', '${gatewayId}'),
                'default'     => '${desc}',
            ],
            // TODO: Add API key fields, sandbox mode, etc.
        ];
    }

    /**
     * Process the payment.
     *
     * @param int $order_id Order ID.
     * @return array{result: string, redirect: string}
     */
    public function process_payment($order_id): array
    {
        $order = wc_get_order($order_id);

        if (!$order) {
            wc_add_notice(__('Order not found.', '${gatewayId}'), 'error');
            return ['result' => 'fail', 'redirect' => ''];
        }

        // TODO: Implement actual payment processing logic here.
        // - Call external payment API
        // - Validate response
        // - Handle errors

        // Mark as on-hold (or processing).
        $order->update_status('on-hold', __('Awaiting payment confirmation.', '${gatewayId}'));

        // Reduce stock.
        wc_reduce_stock_levels($order_id);

        // Empty the cart.
        WC()->cart->empty_cart();

        return [
            'result'   => 'success',
            'redirect' => $this->get_return_url($order),
        ];
    }

    /**
     * Process a refund.
     *
     * @param int        $order_id Order ID.
     * @param float|null $amount   Refund amount.
     * @param string     $reason   Refund reason.
     * @return bool|\\WP_Error
     */
    public function process_refund($order_id, $amount = null, $reason = '')
    {
        // TODO: Implement refund logic.
        return new \\WP_Error('not_implemented', __('Refunds are not yet implemented.', '${gatewayId}'));
    }
}
`;

      const providerCode = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\Providers;

use WPZylos\\Framework\\Core\\ServiceProvider;
use ${rootNamespace}\\WooCommerce\\Gateways\\${gatewayName};

/**
 * Registers the ${gatewayName} payment gateway with WooCommerce.
 */
class ${gatewayName}ServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        // Bindings if needed.
    }

    public function boot(): void
    {
        // Register the payment gateway.
        add_filter('woocommerce_payment_gateways', function (array $gateways): array {
            $gateways[] = ${gatewayName}::class;
            return $gateways;
        });
    }
}
`;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            gateway: gatewayName,
            gatewayId,
            files: [
              { path: `app/WooCommerce/Gateways/${gatewayName}.php`, description: `${title} payment gateway`, code: gatewayCode },
              { path: `app/Providers/${gatewayName}ServiceProvider.php`, description: 'Gateway registration provider', code: providerCode },
            ],
            registrationReminder: `Add ${rootNamespace}\\Providers\\${gatewayName}ServiceProvider::class to config/services.php`,
            requiredHook: "woocommerce_payment_gateways filter (handled by provider)",
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // woo_scaffold_shipping_method — Shipping Method scaffolding
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'woo_scaffold_shipping_method',
    'Generate a WooCommerce Shipping Method class with calculate_shipping(), init_form_fields(), and ServiceProvider registration.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      className: z.string().describe('Class name in PascalCase (e.g., "FlatRateShipping")'),
      methodId: z.string().describe('Shipping method ID (e.g., "custom_flat_rate")'),
      title: z.string().describe('Shipping method title'),
    },
    async ({ rootNamespace, className, methodId, title }) => {
      const shippingCode = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\WooCommerce\\Shipping;

use WC_Shipping_Method;

/**
 * ${className} — Custom WooCommerce Shipping Method.
 */
class ${className} extends WC_Shipping_Method
{
    public function __construct(int $instance_id = 0)
    {
        $this->id                 = '${methodId}';
        $this->instance_id        = absint($instance_id);
        $this->method_title       = __('${title}', '${methodId}');
        $this->method_description = __('Custom shipping method.', '${methodId}');

        $this->supports = [
            'shipping-zones',
            'instance-settings',
            'instance-settings-modal',
        ];

        $this->init_form_fields();
        $this->init_settings();

        $this->title = $this->get_option('title', '${title}');
        $this->enabled = $this->get_option('enabled', 'yes');

        add_action('woocommerce_update_options_shipping_' . $this->id, [$this, 'process_admin_options']);
    }

    public function init_form_fields(): void
    {
        $this->instance_form_fields = [
            'title' => [
                'title'   => __('Method Title', '${methodId}'),
                'type'    => 'text',
                'default' => '${title}',
            ],
            'cost' => [
                'title'       => __('Cost', '${methodId}'),
                'type'        => 'price',
                'placeholder' => '0.00',
                'default'     => '0',
            ],
        ];
    }

    /**
     * Calculate shipping cost.
     *
     * @param array $package Shipping package.
     */
    public function calculate_shipping($package = []): void
    {
        $cost = (float) $this->get_option('cost', 0);

        $this->add_rate([
            'id'      => $this->get_rate_id(),
            'label'   => $this->title,
            'cost'    => $cost,
            'package' => $package,
        ]);
    }
}
`;

      const providerCode = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\Providers;

use WPZylos\\Framework\\Core\\ServiceProvider;

class ${className}ServiceProvider extends ServiceProvider
{
    public function register(): void {}

    public function boot(): void
    {
        add_filter('woocommerce_shipping_methods', function (array $methods): array {
            $methods['${methodId}'] = \\${rootNamespace}\\WooCommerce\\Shipping\\${className}::class;
            return $methods;
        });
    }
}
`;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            shippingMethod: className,
            methodId,
            files: [
              { path: `app/WooCommerce/Shipping/${className}.php`, description: 'Shipping method class', code: shippingCode },
              { path: `app/Providers/${className}ServiceProvider.php`, description: 'Shipping registration provider', code: providerCode },
            ],
            registrationReminder: `Add ${rootNamespace}\\Providers\\${className}ServiceProvider::class to config/services.php`,
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // woo_scaffold_email — WooCommerce Email class
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'woo_scaffold_email',
    'Generate a custom WooCommerce Email class with trigger(), get_content_html(), get_content_plain(), and ServiceProvider.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      className: z.string().describe('Email class name (e.g., "OrderApprovedEmail")'),
      emailId: z.string().describe('Email ID slug (e.g., "order_approved")'),
      title: z.string().describe('Email title (e.g., "Order Approved")'),
      recipientType: z.enum(['customer', 'admin']).optional().describe('Who receives this email (default: customer)'),
    },
    async ({ rootNamespace, className, emailId, title, recipientType }) => {
      const recipient = recipientType || 'customer';

      const emailCode = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\WooCommerce\\Emails;

use WC_Email;
use WC_Order;

/**
 * ${className} — Custom WooCommerce email.
 */
class ${className} extends WC_Email
{
    public function __construct()
    {
        $this->id             = '${emailId}';
        $this->title          = __('${title}', '${emailId}');
        $this->description    = __('${title} notification email.', '${emailId}');
        $this->template_base  = plugin_dir_path(dirname(__DIR__, 2)) . 'resources/woocommerce/emails/';
        $this->template_html  = '${emailId}.php';
        $this->template_plain = 'plain/${emailId}.php';
        $this->customer_email = ${recipient === 'customer' ? 'true' : 'false'};
${recipient === 'admin' ? "        $this->recipient     = $this->get_option('recipient', get_option('admin_email'));\n" : ''}
        $this->placeholders = [
            '{order_number}' => '',
            '{order_date}'   => '',
        ];

        // Trigger on custom action.
        add_action('${emailId}_notification', [$this, 'trigger'], 10, 1);

        parent::__construct();
    }

    /**
     * Trigger the email.
     */
    public function trigger(int $order_id): void
    {
        $order = wc_get_order($order_id);
        if (!$order) {
            return;
        }

        $this->object = $order;
        $this->recipient = $order->get_billing_email();
        $this->placeholders['{order_number}'] = $order->get_order_number();
        $this->placeholders['{order_date}']   = wc_format_datetime($order->get_date_created());

        if (!$this->is_enabled() || !$this->get_recipient()) {
            return;
        }

        $this->send(
            $this->get_recipient(),
            $this->get_subject(),
            $this->get_content(),
            $this->get_headers(),
            $this->get_attachments()
        );
    }

    public function get_content_html(): string
    {
        return wc_get_template_html(
            $this->template_html,
            [
                'order'              => $this->object,
                'email_heading'      => $this->get_heading(),
                'additional_content' => $this->get_additional_content(),
                'sent_to_admin'      => false,
                'plain_text'         => false,
                'email'              => $this,
            ],
            '',
            $this->template_base
        );
    }

    public function get_content_plain(): string
    {
        return wc_get_template_html(
            $this->template_plain,
            [
                'order'              => $this->object,
                'email_heading'      => $this->get_heading(),
                'additional_content' => $this->get_additional_content(),
                'sent_to_admin'      => false,
                'plain_text'         => true,
                'email'              => $this,
            ],
            '',
            $this->template_base
        );
    }

    public function get_default_subject(): string
    {
        return __('[{site_title}]: ${title} — Order #{order_number}', '${emailId}');
    }

    public function get_default_heading(): string
    {
        return __('${title}', '${emailId}');
    }
}
`;

      const providerCode = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\Providers;

use WPZylos\\Framework\\Core\\ServiceProvider;
use ${rootNamespace}\\WooCommerce\\Emails\\${className};

class ${className}ServiceProvider extends ServiceProvider
{
    public function register(): void {}

    public function boot(): void
    {
        add_filter('woocommerce_email_classes', function (array $emails): array {
            $emails['${className}'] = new ${className}();
            return $emails;
        });
    }
}
`;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            email: className,
            emailId,
            recipient,
            files: [
              { path: `app/WooCommerce/Emails/${className}.php`, description: 'Custom email class', code: emailCode },
              { path: `app/Providers/${className}ServiceProvider.php`, description: 'Email registration provider', code: providerCode },
              { path: `resources/woocommerce/emails/${emailId}.php`, description: 'HTML email template (create this)', code: `<?php\n// HTML email template for ${title}\n// Available vars: $order, $email_heading, $additional_content, $email\n?>\n` },
            ],
            triggerUsage: `do_action('${emailId}_notification', $order_id);`,
            registrationReminder: `Add ${rootNamespace}\\Providers\\${className}ServiceProvider::class to config/services.php`,
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // woo_scaffold_widget — WooCommerce Widget
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'woo_scaffold_widget',
    'Generate a WooCommerce/WordPress Widget class with form(), update(), and widget() methods.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      className: z.string().describe('Widget class name (e.g., "RecentProductsWidget")'),
      widgetId: z.string().describe('Widget ID (e.g., "recent_products_custom")'),
      title: z.string().describe('Widget title'),
    },
    async ({ rootNamespace, className, widgetId, title }) => {
      const code = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\WooCommerce\\Widgets;

use WP_Widget;

/**
 * ${className} — Custom widget.
 */
class ${className} extends WP_Widget
{
    public function __construct()
    {
        parent::__construct(
            '${widgetId}',
            __('${title}', '${widgetId}'),
            ['description' => __('${title} widget.', '${widgetId}')]
        );
    }

    /**
     * Frontend widget output.
     */
    public function widget($args, $instance): void
    {
        echo $args['before_widget'];
        echo $args['before_title'] . esc_html($instance['title'] ?? '${title}') . $args['after_title'];

        // TODO: Widget output logic here.
        echo '<p>' . esc_html__('Widget content goes here.', '${widgetId}') . '</p>';

        echo $args['after_widget'];
    }

    /**
     * Admin form.
     */
    public function form($instance): void
    {
        $title = $instance['title'] ?? '${title}';
        ?>
        <p>
            <label for="<?php echo esc_attr($this->get_field_id('title')); ?>">
                <?php echo esc_html__('Title:', '${widgetId}'); ?>
            </label>
            <input class="widefat"
                   id="<?php echo esc_attr($this->get_field_id('title')); ?>"
                   name="<?php echo esc_attr($this->get_field_name('title')); ?>"
                   type="text"
                   value="<?php echo esc_attr($title); ?>">
        </p>
        <?php
    }

    /**
     * Save settings.
     */
    public function update($new_instance, $old_instance): array
    {
        return [
            'title' => sanitize_text_field($new_instance['title'] ?? ''),
        ];
    }
}
`;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            widget: className,
            widgetId,
            files: [
              { path: `app/WooCommerce/Widgets/${className}.php`, description: 'Widget class', code },
            ],
            registrationCode: `add_action('widgets_init', function() { register_widget(\\${rootNamespace}\\WooCommerce\\Widgets\\${className}::class); });`,
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // woo_scaffold_product_tab — Custom product tab
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'woo_scaffold_product_tab',
    'Generate a custom WooCommerce product data tab (admin) with fields and save logic, or a frontend product page tab.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      tabName: z.string().describe('Tab name in PascalCase (e.g., "CustomFields")'),
      tabId: z.string().describe('Tab ID slug (e.g., "custom_fields")'),
      tabLabel: z.string().describe('Tab display label'),
      location: z.enum(['admin', 'frontend', 'both']).optional().describe('Where to add the tab (default: admin)'),
      fields: z.string().optional().describe('Comma-separated field names for admin tab'),
    },
    async ({ rootNamespace, tabName, tabId, tabLabel, location, fields }) => {
      const loc = location || 'admin';
      const fieldList = fields?.split(',').map((f) => f.trim()) || ['custom_field_1'];
      const files: { path: string; description: string; code: string }[] = [];

      // Admin product data tab
      if (loc === 'admin' || loc === 'both') {
        const adminCode = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\WooCommerce\\Admin;

/**
 * ${tabName}Tab — Custom product data tab in admin.
 */
class ${tabName}Tab
{
    /**
     * Register hooks for the custom tab.
     */
    public function register(): void
    {
        add_filter('woocommerce_product_data_tabs', [$this, 'addTab']);
        add_action('woocommerce_product_data_panels', [$this, 'addPanel']);
        add_action('woocommerce_process_product_meta', [$this, 'saveFields']);
    }

    /**
     * Add the tab.
     */
    public function addTab(array $tabs): array
    {
        $tabs['${tabId}'] = [
            'label'    => __('${tabLabel}', 'woocommerce'),
            'target'   => '${tabId}_product_data',
            'class'    => [],
            'priority' => 70,
        ];
        return $tabs;
    }

    /**
     * Tab panel content.
     */
    public function addPanel(): void
    {
        global $post;
        echo '<div id="${tabId}_product_data" class="panel woocommerce_options_panel">';
${fieldList.map((f) => `
        woocommerce_wp_text_input([
            'id'    => '_${tabId}_${f}',
            'label' => __('${f.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())}', 'woocommerce'),
        ]);`).join('')}

        echo '</div>';
    }

    /**
     * Save custom fields.
     */
    public function saveFields(int $post_id): void
    {
${fieldList.map((f) => `        if (isset($_POST['_${tabId}_${f}'])) {
            update_post_meta($post_id, '_${tabId}_${f}', sanitize_text_field(wp_unslash($_POST['_${tabId}_${f}'])));
        }`).join('\n')}
    }
}
`;
        files.push({
          path: `app/WooCommerce/Admin/${tabName}Tab.php`,
          description: `Admin product data tab: ${tabLabel}`,
          code: adminCode,
        });
      }

      // Frontend product tab
      if (loc === 'frontend' || loc === 'both') {
        const frontendCode = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\WooCommerce\\Frontend;

/**
 * ${tabName}FrontendTab — Custom frontend product page tab.
 */
class ${tabName}FrontendTab
{
    public function register(): void
    {
        add_filter('woocommerce_product_tabs', [$this, 'addTab']);
    }

    public function addTab(array $tabs): array
    {
        $tabs['${tabId}'] = [
            'title'    => __('${tabLabel}', 'woocommerce'),
            'priority' => 50,
            'callback' => [$this, 'renderTab'],
        ];
        return $tabs;
    }

    public function renderTab(): void
    {
        global $product;
        // TODO: Output tab content.
        echo '<h2>' . esc_html__('${tabLabel}', 'woocommerce') . '</h2>';
        echo '<p>' . esc_html__('Tab content here.', 'woocommerce') . '</p>';
    }
}
`;
        files.push({
          path: `app/WooCommerce/Frontend/${tabName}FrontendTab.php`,
          description: `Frontend product page tab: ${tabLabel}`,
          code: frontendCode,
        });
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            tab: tabName,
            tabId,
            location: loc,
            fields: fieldList,
            files,
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // woo_validate_integration — Validate WooCommerce integration
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'woo_validate_integration',
    'Validate a plugin\'s WooCommerce integration: HPOS compatibility declaration, feature compatibility, proper hook usage, WC dependency check, template override safety.',
    {
      path: z.string().describe('Absolute path to the plugin root'),
    },
    async ({ path }) => {
      const pluginPath = resolve(path);
      const findings: { severity: string; rule: string; message: string; suggestion?: string }[] = [];

      const phpFiles = await fg('**/*.php', {
        cwd: pluginPath, onlyFiles: true, absolute: true,
        ignore: ['**/vendor/**', '**/node_modules/**'],
      });

      let hasHposDeclaration = false;
      let hasWcDependencyCheck = false;
      let hasBeforeWcInit = false;

      for (const file of phpFiles) {
        const content = await readFile(file, 'utf-8');
        const relPath = relative(pluginPath, file);

        // Check for HPOS compatibility declaration
        if (content.includes('custom_order_tables') || content.includes('CustomOrdersTableController')) {
          hasHposDeclaration = true;
        }

        // Check for before_woocommerce_init usage
        if (content.includes('before_woocommerce_init')) {
          hasBeforeWcInit = true;
        }

        // Check for WC dependency check
        if (content.includes("class_exists('WooCommerce')") ||
            content.includes("class_exists('woocommerce')") ||
            content.includes('is_plugin_active') ||
            content.includes('woocommerce/woocommerce.php')) {
          hasWcDependencyCheck = true;
        }

        // Check for direct $wpdb usage on WC tables
        const lines = content.split('\n');
        lines.forEach((line, i) => {
          if (/\$wpdb->.*wc_order|_woocommerce_order|_wc_order/.test(line) && !/prepare/.test(line)) {
            findings.push({
              severity: 'warning',
              rule: 'woo.direct-table-access',
              message: `Direct WC table access in ${relPath}:${i + 1} — use WC CRUD API instead`,
              suggestion: 'Use wc_get_order(), $order->get_meta(), WC_Order_Query instead of raw SQL',
            });
          }

          // Deprecated functions
          if (/\bwoocommerce_get_page_id\b/.test(line)) {
            findings.push({
              severity: 'warning',
              rule: 'woo.deprecated',
              message: `Deprecated function woocommerce_get_page_id() in ${relPath}:${i + 1}`,
              suggestion: 'Use wc_get_page_id() instead',
            });
          }

          if (/\bget_product\s*\(\s*\$/.test(line) && !line.includes('wc_get_product')) {
            findings.push({
              severity: 'info',
              rule: 'woo.best-practice',
              message: `Use wc_get_product() instead of get_product() in ${relPath}:${i + 1}`,
            });
          }
        });
      }

      // Overall checks
      if (!hasHposDeclaration) {
        findings.push({
          severity: 'warning',
          rule: 'woo.hpos-compatibility',
          message: 'No HPOS (High-Performance Order Storage) compatibility declared',
          suggestion: "Add before_woocommerce_init hook with \\Automattic\\WooCommerce\\Utilities\\FeaturesUtil::declare_compatibility('custom_order_tables', __FILE__)",
        });
      }

      if (!hasWcDependencyCheck) {
        findings.push({
          severity: 'error',
          rule: 'woo.dependency-check',
          message: 'No WooCommerce dependency check found',
          suggestion: "Add class_exists('WooCommerce') check before bootstrapping WC-dependent code",
        });
      }

      if (!hasBeforeWcInit) {
        findings.push({
          severity: 'info',
          rule: 'woo.lifecycle',
          message: 'No before_woocommerce_init hook found — recommended for feature compatibility declarations',
          suggestion: 'Use before_woocommerce_init action to declare HPOS and block-based checkout compatibility',
        });
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            pluginPath,
            filesScanned: phpFiles.length,
            passed: !findings.some((f) => f.severity === 'error'),
            summary: {
              errors: findings.filter((f) => f.severity === 'error').length,
              warnings: findings.filter((f) => f.severity === 'warning').length,
              info: findings.filter((f) => f.severity === 'info').length,
            },
            findings,
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // woo_scaffold_rest_extension — Extend WC REST API
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'woo_scaffold_rest_extension',
    'Generate a WooCommerce REST API extension controller that adds custom endpoints under the WC REST API namespace.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      resourceName: z.string().describe('Resource name (e.g., "CustomReport")'),
      restBase: z.string().describe('REST route base (e.g., "custom-reports")'),
      endpoints: z.string().optional().describe('Endpoints: index,show,create (default: index,show)'),
    },
    async ({ rootNamespace, resourceName, restBase, endpoints }) => {
      const eps = (endpoints || 'index,show').split(',').map((e) => e.trim());

      const code = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\WooCommerce\\RestApi;

use WP_REST_Controller;
use WP_REST_Server;
use WP_REST_Request;
use WP_REST_Response;
use WP_Error;

/**
 * ${resourceName} REST API Controller.
 *
 * Registers under: /wp-json/wc/v3/${restBase}
 */
class ${resourceName}Controller extends WP_REST_Controller
{
    protected $namespace = 'wc/v3';
    protected $rest_base = '${restBase}';

    /**
     * Register routes.
     */
    public function register_routes(): void
    {
${eps.includes('index') ? `        register_rest_route($this->namespace, '/' . $this->rest_base, [
            [
                'methods'             => WP_REST_Server::READABLE,
                'callback'            => [$this, 'get_items'],
                'permission_callback' => [$this, 'get_items_permissions_check'],
            ],
${eps.includes('create') ? `            [
                'methods'             => WP_REST_Server::CREATABLE,
                'callback'            => [$this, 'create_item'],
                'permission_callback' => [$this, 'create_item_permissions_check'],
            ],
` : ''}        ]);\n` : ''}
${eps.includes('show') ? `        register_rest_route($this->namespace, '/' . $this->rest_base . '/(?P<id>[\\\\d]+)', [
            [
                'methods'             => WP_REST_Server::READABLE,
                'callback'            => [$this, 'get_item'],
                'permission_callback' => [$this, 'get_item_permissions_check'],
                'args'                => ['id' => ['validate_callback' => 'absint']],
            ],
        ]);\n` : ''}    }

    public function get_items_permissions_check($request): bool
    {
        return current_user_can('manage_woocommerce');
    }

${eps.includes('show') ? `    public function get_item_permissions_check($request): bool
    {
        return $this->get_items_permissions_check($request);
    }\n` : ''}
${eps.includes('create') ? `    public function create_item_permissions_check($request): bool
    {
        return current_user_can('manage_woocommerce');
    }\n` : ''}
    /**
     * Get items.
     */
    public function get_items($request): WP_REST_Response
    {
        // TODO: Implement item listing.
        return new WP_REST_Response(['items' => []], 200);
    }

${eps.includes('show') ? `    /**
     * Get single item.
     */
    public function get_item($request): WP_REST_Response
    {
        $id = (int) $request['id'];
        // TODO: Implement single item retrieval.
        return new WP_REST_Response(['id' => $id], 200);
    }\n` : ''}
${eps.includes('create') ? `    /**
     * Create item.
     */
    public function create_item($request): WP_REST_Response
    {
        // TODO: Implement creation.
        return new WP_REST_Response(['created' => true], 201);
    }\n` : ''}
}
`;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            resource: resourceName,
            restBase,
            namespace: 'wc/v3',
            fullUrl: `/wp-json/wc/v3/${restBase}`,
            endpoints: eps,
            files: [
              { path: `app/WooCommerce/RestApi/${resourceName}Controller.php`, description: 'WC REST API controller', code },
            ],
            registrationCode: `add_action('rest_api_init', function() { (new \\${rootNamespace}\\WooCommerce\\RestApi\\${resourceName}Controller())->register_routes(); });`,
          }, null, 2),
        }],
      };
    }
  );
}
